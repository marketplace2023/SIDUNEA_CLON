import { malformed, type Envelope } from "../../../platform/edi/envelope.js";
import { fromUnit, readX12, unitCode, x12, type Row } from "../../../platform/edi/x12.js"; // prettier-ignore

/**
 * Documentos X12 004010 entre el depositante y su almacén.
 * Los segmentos y posiciones siguen el diccionario público de Stedi para la versión 4010.
 */
const day = (e: Envelope) => e.at.slice(0, 8);
const hour = (e: Envelope) => e.at.slice(8, 12);
const compact = (date: string) => date.replaceAll("-", "").slice(0, 8);
/** 40.0000 → 40. X12 no admite ceros sobrantes en cantidades de longitud corta. */
const qty = (value: string | number) => String(Number(value));
const parties = (warehouse: string, depositor: string): Row[] => [
  ["N1", "WH", warehouse.slice(0, 60)],
  ["N1", "DE", depositor.slice(0, 60)],
];

type Document = {
  code: string;
  contract: string;
  warehouse: string;
  depositor: string;
};
type Item = {
  custody: string;
  lot: string | null;
  description: string;
  uom: string;
};
export type ReceiptNotice = Document & {
  order: string;
  shipment: string | null;
  lines: (Item & {
    expected: string;
    received: string;
    damaged: string;
    bl: string | null;
  })[];
};
const sum = (values: string[]) =>
  qty(values.reduce((total, value) => total + Number(value), 0));

/** 944: el almacén confirma lo que recibió. */
export const receiptAdvice = (d: ReceiptNotice) => (e: Envelope) =>
  x12(e, "944", [
    ["W17", "F", day(e), d.code.slice(-12), d.order, d.shipment],
    ...parties(d.warehouse, d.depositor),
    ["N9", "CT", d.contract],
    ...d.lines.flatMap((line): Row[] => [
      ["W07", qty(line.received), unitCode(line.uom), "", "LT", line.custody],
      ["G69", line.description.slice(0, 45)],
      ...(line.bl ? ([["N9", "BM", line.bl]] as Row[]) : []),
    ]),
    [
      "W14",
      sum(d.lines.map((line) => line.received)),
      sum(d.lines.map((line) => line.expected)),
      sum(d.lines.map((line) => line.damaged)),
    ],
  ]);

export type Dispatch = Document & {
  order: string;
  act: string;
  deliveredOn: string;
  plate: string;
  seal: string | null;
  packages: string;
  weight: string;
  deliveredTo: string;
  lines: (Item & { quantity: string; units: { sscc: string | null; quantity: string }[] })[]; // prettier-ignore
};
const labels = (line: Dispatch["lines"][number]): Row[] =>
  line.units.flatMap((unit) =>
    unit.sscc ? ([["MAN", "GM", unit.sscc]] as Row[]) : [],
  );

/** 945: el almacén confirma lo que despachó. */
export const shippingAdvice = (d: Dispatch) => (e: Envelope) =>
  x12(e, "945", [
    ["W06", "F", d.order, compact(d.deliveredOn), d.act],
    ...parties(d.warehouse, d.depositor),
    ["N1", "ST", d.deliveredTo.slice(0, 60)],
    ["N9", "CT", d.contract],
    ["W27", "M", "", d.plate],
    ...d.lines.flatMap((line, index): Row[] => [
      ["LX", index + 1],
      ...labels(line),
      ["W12", "CC", qty(line.quantity), qty(line.quantity), "", unitCode(line.uom), "", "LT", line.custody], // prettier-ignore
      ["G69", line.description.slice(0, 45)],
    ]),
    ["W03", qty(d.packages), qty(d.weight), "KG"],
  ]);

/** 856: embarque, orden, estiba con su SSCC y artículo. */
export const shipNotice = (d: Dispatch) => (e: Envelope) => {
  const rows: Row[] = [
    ["BSN", "00", d.act, compact(d.deliveredOn), hour(e), "0001"],
    ["DTM", "011", compact(d.deliveredOn)],
  ];
  let level = 0;
  const add = (parent: number | "", code: string, ...content: Row[]) => {
    level += 1;
    rows.push(["HL", level, parent, code, code === "I" ? 0 : 1], ...content);
    return level;
  };
  const shipment = add(
    "",
    "S",
    ["TD1", "", qty(d.packages), "", "", "", "G", qty(d.weight), "KG"],
    ["TD3", "TL", "", d.plate, "", "", "", "", "", d.seal],
    ["N1", "SF", d.warehouse.slice(0, 60)],
    ["N1", "ST", d.deliveredTo.slice(0, 60)],
  );
  const order = add(shipment, "O", ["PRF", d.order]);
  for (const line of d.lines)
    for (const unit of line.units.length
      ? line.units
      : [{ sscc: null, quantity: line.quantity }]) {
      const pallet = add(order, "T", ...(unit.sscc ? ([["MAN", "GM", unit.sscc]] as Row[]) : [])); // prettier-ignore
      add(
        pallet,
        "I",
        ["LIN", "", "LT", line.custody],
        ["SN1", "", qty(unit.quantity), unitCode(line.uom)],
        ["PID", "F", "", "", "", line.description.slice(0, 80)],
      );
    }
  rows.push(["CTT", level]);
  return x12(e, "856", rows);
};

export type Stock = Document & {
  lines: (Item & { onHand: string; reserved: string })[];
};
/** 846: existencias bajo custodia. */
export const inventoryAdvice = (d: Stock) => (e: Envelope) =>
  x12(e, "846", [
    ["BIA", "00", "DD", e.reference.slice(-14), day(e), hour(e)],
    ...parties(d.warehouse, d.depositor),
    ...d.lines.flatMap((line, index): Row[] => [
      ["LIN", index + 1, "LT", line.custody],
      ["PID", "F", "", "", "", line.description.slice(0, 80)],
      ["QTY", "17", qty(line.onHand), unitCode(line.uom)],
      ["QTY", "33", qty(Number(line.onHand) - Number(line.reserved)), unitCode(line.uom)], // prettier-ignore
    ]),
    ["CTT", d.lines.length],
  ]);

export type Invoice = {
  number: string;
  issuedOn: string;
  dueOn: string | null;
  currency: string;
  tax: string;
  total: string;
  seller: string;
  buyer: string;
  lines: { description: string; quantity: string; price: string }[];
};
/** 810: la factura del prestador. */
export const invoice = (d: Invoice) => (e: Envelope) =>
  x12(e, "810", [
    ["BIG", compact(d.issuedOn), d.number],
    ["CUR", "SE", d.currency],
    ["N1", "SE", d.seller.slice(0, 60)],
    ["N1", "BY", d.buyer.slice(0, 60)],
    ...(d.dueOn ? ([["DTM", "814", compact(d.dueOn)]] as Row[]) : []),
    ...d.lines.flatMap((line, index): Row[] => [
      ["IT1", index + 1, qty(line.quantity), "EA", qty(line.price)],
      ["PID", "F", "", "", "", line.description.slice(0, 80)],
    ]),
    // El total viaja en céntimos, sin punto decimal.
    ["TDS", Math.round(Number(d.total) * 100)],
    ...(Number(d.tax) > 0 ? ([["TXI", "VA", qty(d.tax)]] as Row[]) : []),
    ["CTT", d.lines.length],
  ]);

const amount = (value: string | undefined, segment: string) => {
  if (!value || !/^\d{1,12}(\.\d{1,4})?$/.test(value) || !(Number(value) > 0))
    malformed(`La cantidad de ${segment} no es válida.`);
  return value;
};
function open(message: string, set: string, first: string) {
  const file = readX12(message);
  if (file.set !== set) malformed(`Se espera un documento ${set}.`);
  const head = file.rows[0];
  if (head?.[0] !== first || !head[2])
    malformed(`Falta el segmento ${first} con el número de orden.`);
  const pick = (tag: string, qualifier: string, position = 2) =>
    file.rows.find((row) => row[0] === tag && row[1] === qualifier)?.[position];
  const contract = pick("N9", "CT");
  if (!contract) malformed("Falta N9*CT con el código del contrato.");
  return { rows: file.rows, order: head[2], contract, pick };
}
/** 943: el depositante anuncia lo que envía al almacén. */
export function readStockTransfer(message: string) {
  const { rows, order, contract, pick } = open(message, "943", "W06");
  const date = pick("G62", "17") ?? "",
    time = pick("G62", "17", 4) ?? "1200";
  if (!/^\d{8}$/.test(date) || !/^\d{4}/.test(time))
    malformed("Falta G62*17 con la fecha prevista de llegada.");
  const lines: {
    description: string;
    quantity: string;
    uom: string;
    blReference: string | null;
  }[] = [];
  for (const row of rows) {
    const current = lines.at(-1);
    if (row[0] === "W04")
      lines.push({
        quantity: amount(row[1], "W04"),
        uom: fromUnit(row[2] ?? "") ?? malformed("W04 usa una unidad que el almacén no maneja."), // prettier-ignore
        description: row[5] ?? "",
        blReference: null,
      });
    else if (current && row[0] === "G69" && row[1])
      current.description = row[1];
    else if (current && row[0] === "N9" && row[1] === "BM")
      current.blReference = row[2] ?? null;
  }
  if (!lines.length || lines.some((line) => !line.description))
    malformed("Cada renglón W04 necesita su descripción en G69.");
  return {
    order,
    contract,
    origin: pick("N1", "SF") ?? "Archivo 943",
    expectedAt: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${time.slice(0, 2)}:${time.slice(2, 4)}:00-04:00`,
    lines,
  };
}
/** 940: el depositante ordena despachar parte de su mercancía. */
export function readShippingOrder(message: string) {
  const { rows, order, contract } = open(message, "940", "W05");
  const lines = rows
    .filter((row) => row[0] === "W01")
    .map((row) => ({
      quantity: amount(row[1], "W01"),
      uom: fromUnit(row[2] ?? "") ?? malformed("W01 usa una unidad que el almacén no maneja."), // prettier-ignore
      custody:
        (row[4] === "LT" ? row[5] : row[13]) ||
        malformed("W01 debe llevar LT y el código de custodia."),
    }));
  if (!lines.length) malformed("La orden no tiene renglones W01.");
  if (new Set(lines.map((line) => line.custody)).size !== lines.length)
    malformed("Reúne cada custodia en un solo renglón.");
  return { order, contract, lines };
}
