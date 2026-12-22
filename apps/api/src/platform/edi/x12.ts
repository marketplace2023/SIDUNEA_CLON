import { malformed, type Envelope } from "./envelope.js";

type Value = string | number | null | undefined;
export type Row = [string, ...Value[]];
/** Identificador de grupo funcional de cada conjunto 004010. */
export const groups = {
  "940": "OW",
  "943": "AR",
  "944": "RE",
  "945": "SW",
  "846": "IB",
  "856": "SH",
  "810": "IN",
  "997": "FA",
} as const;
export type SetCode = keyof typeof groups;

// X12 usa el juego de caracteres básico: sin tildes ni separadores dentro de los datos.
const clean = (value: Value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[*~>\r\n]+/g, " ")
    .replace(/[^\x20-\x7e]/g, "")
    .trim();
const party = (id: string) =>
  id
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, 15);
/** Número de control de 9 dígitos que sale de la referencia del mensaje. */
export const control = (reference: string) =>
  String(parseInt(reference.slice(-8), 16) % 1_000_000_000).padStart(9, "0");
/** Unidad de medida X12. Las unidades propias sin equivalente viajan como «EA» y con su código en la descripción. */
const units: Record<string, string> = {
  PAL: "PL",
  CAJ: "CA",
  UND: "EA",
  KG: "KG",
};
export const unitCode = (uom: string) => units[uom] ?? "EA";
export const fromUnit = (code: string) =>
  Object.keys(units).find((key) => units[key] === code);

export function x12(envelope: Envelope, set: SetCode, rows: Row[]) {
  const id = control(envelope.reference);
  const { at } = envelope;
  const body: Row[] = [["ST", set, "0001"], ...rows];
  body.push(["SE", body.length + 1, "0001"]);
  const all: Row[] = [
    ["GS", groups[set], party(envelope.from), party(envelope.to), at.slice(0, 8), at.slice(8, 12), Number(id), "X", "004010"], // prettier-ignore
    ...body,
    ["GE", 1, Number(id)],
    ["IEA", 1, id],
  ];
  const pad = (value: string, size: number) =>
    value.padEnd(size).slice(0, size);
  // La cabecera ISA tiene ancho fijo: de ella salen los separadores del resto.
  const head = ["ISA", "00", pad("", 10), "00", pad("", 10), "ZZ", pad(party(envelope.from), 15), "ZZ", pad(party(envelope.to), 15), at.slice(2, 8), at.slice(8, 12), "U", "00401", id, "0", "P", ">"].join("*"); // prettier-ignore
  return [
    head,
    ...all.map((row) => row.map(clean).join("*").replace(/\*+$/, "")),
  ]
    .map((line) => line + "~")
    .join("\n");
}

export function readX12(message: string) {
  const text = message.trim();
  if (!text.startsWith("ISA") || text.length < 107)
    malformed("Se espera un archivo X12 que empiece por la cabecera ISA.");
  const element = text[3]!,
    end = text[105]!;
  if (/[A-Za-z0-9\s]/.test(element) || /[A-Za-z0-9 ]/.test(end))
    malformed("La cabecera ISA no tiene el ancho fijo de 106 caracteres.");
  const rows = text
    .split(end)
    .map((line) => line.trim().split(element))
    .filter((row) => row[0]);
  const [isa, gs, st] = rows,
    [se, ge, iea] = rows.slice(-3);
  const body = rows.slice(3, -3);
  if (
    isa?.length !== 17 ||
    gs?.[0] !== "GS" ||
    st?.[0] !== "ST" ||
    se?.[0] !== "SE" ||
    ge?.[0] !== "GE" ||
    iea?.[0] !== "IEA" ||
    body.some((row) => ["ST", "SE", "GS", "GE"].includes(row[0]!))
  )
    malformed("El archivo debe llevar un solo documento X12 completo.");
  if (
    isa[13] !== iea[2] ||
    gs[6] !== ge[2] ||
    st[2] !== se[2] ||
    se[1] !== String(body.length + 2) ||
    iea[1] !== "1" ||
    ge[1] !== "1"
  )
    malformed("Los números de control o el conteo de segmentos no coinciden.");
  if (gs[8] !== "004010") malformed("Se espera la versión 004010.");
  const set = st[1] ?? "";
  if (groups[set as SetCode] !== gs[1])
    malformed("El grupo funcional no corresponde al documento.");
  return {
    set,
    group: gs[6]!,
    control: st[2]!,
    from: gs[2]!,
    to: gs[3]!,
    rows: body,
  };
}
