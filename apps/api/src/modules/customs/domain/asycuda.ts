import { malformed, stamp } from "../../../platform/edi/envelope.js";
import { all, child, document, node, optional, readXml, required, type Node } from "../../../platform/edi/xml.js"; // prettier-ignore

/**
 * Archivos XML de ASYCUDA World. Los nombres y el orden de las etiquetas salen de dos documentos de la UNCTAD:
 * «Cargo Manifest – XML Message Description» (Awmds y Awbolds) y «CUSDEC – XML Message Description» (declaración).
 */
export interface Bill {
  number: string;
  parent: string | null;
  issuer: string;
  issuedOn: string;
  consignee: string;
  taxId: string;
  goods: string;
  packages: string;
  uom: string;
  weight: string;
  containers: {
    number: string;
    seal: string;
    weight: string;
    isoType: string | null;
  }[];
}
export interface Manifest {
  mode: string;
  office: string;
  reference: string;
  carrier: string;
  carrierTax: string;
  vehicle: string;
  imo: string | null;
  flag: string;
  voyage: string;
  master: string | null;
  loading: string;
  discharge: string;
  eta: string;
  departure: string;
  packages: string;
  weight: string;
  bills: Bill[];
}
// Modos de transporte de la Recomendación 19 de la CEPE.
const modes: Record<string, string> = {
  maritimo: "1",
  terrestre: "3",
  aereo: "4",
};
const natures = { "23": "importación", "24": "tránsito", "26": "a bordo" };
const number = (value: string) => String(Number(value));
const total = (values: string[]) =>
  String(Number(values.reduce((sum, v) => sum + Number(v), 0).toFixed(4)));

function bill(item: Bill, line: number, manifest: Manifest, children = false) {
  return node("Bol_segment", [
    node("Bol_id", [
      node("Bol_reference", item.number),
      node("Line_number", line),
      node("Bol_nature", "23"),
      node("Bol_type_code", item.parent ? "HBL" : children ? "MBL" : "BL"),
      node("Master_bol_ref_number", item.parent),
    ]),
    node("Load_unload_place", [
      node("Place_of_loading_code", manifest.loading),
      node("Place_of_unloading_code", manifest.discharge),
    ]),
    node("Traders_segment", [
      node("Exporter", [node("Exporter_name", item.issuer)]),
      node("Notify", [node("Notify_name", item.consignee)]),
      node("Consignee", [
        node("Consignee_code", item.taxId),
        node("Consignee_name", item.consignee),
      ]),
    ]),
    ...item.containers.map((unit) =>
      node("ctn_segment", [
        node("Ctn_reference", unit.number),
        node("Number_of_packages", ""),
        node("Type_of_container", unit.isoType),
        node("Empty_Full", "FCL"),
        node("Marks1", unit.seal),
        node("Goods_weight", number(unit.weight)),
      ]),
    ),
    node("Goods_segment", [
      node("Number_of_packages", number(item.packages)),
      node("Package_type_code", item.uom),
      node("Gross_mass", number(item.weight)),
      node("Shipping_marks", "S/M"),
      node("Goods_description", item.goods),
      node("Num_of_ctn_for_this_bol", item.containers.length),
    ]),
  ]);
}

export function writeManifest(m: Manifest) {
  const masters = m.bills.filter((item) => !item.parent);
  const [date, time] = when(m.eta);
  return document(
    node("Awmds", [
      node("General_segment", [
        node("General_segment_id", [
          node("Customs_office_code", m.office),
          node("Voyage_number", m.voyage),
          node("Date_of_departure", m.departure),
          node("Date_of_arrival", date),
          node("Time_of_arrival", time),
        ]),
        node("Totals_segment", [
          node("Total_number_of_bols", masters.length),
          node("Total_number_of_packages", number(m.packages)),
          node(
            "Total_number_of_containers",
            new Set(masters.flatMap((b) => b.containers.map((c) => c.number))).size, // prettier-ignore
          ),
          node("Total_gross_mass", number(m.weight)),
        ]),
        node("Transport_information", [
          node("Carrier", [
            node("Carrier_code", m.carrierTax),
            node("Carrier_name", m.carrier),
          ]),
          node("Mode_of_transport_code", modes[m.mode]),
          node("Identity_of_transporter", m.vehicle),
          node("Nationality_of_transporter_code", m.flag),
          node("Registration_number_of_transport_code", m.imo),
          node("Master_information", m.master),
        ]),
        node("Load_unload_place", [
          node("Place_of_departure_code", m.loading),
          node("Place_of_destination_code", m.discharge),
        ]),
      ]),
      ...masters.map((item, index) =>
        bill(
          item,
          index + 1,
          m,
          m.bills.some((b) => b.parent === item.number),
        ),
      ),
    ]),
  );
}
/** Awbolds: los conocimientos hijos de un solo conocimiento principal. */
export function writeHouses(m: Manifest, master: string) {
  const houses = m.bills.filter((item) => item.parent === master);
  if (!houses.length) malformed("Ese conocimiento no se ha desagrupado.");
  return document(
    node("Awbolds", [
      node("Master_bol", [
        node("Customs_office_code", m.office),
        node("Voyage_number", m.voyage),
        node("Date_of_departure", m.departure),
        node("Reference_number", master),
      ]),
      ...houses.map((item, index) => bill(item, index + 1, m)),
    ]),
  );
}
function when(value: string): [string, string] {
  const at = stamp(value);
  return [
    `${at.slice(0, 4)}-${at.slice(4, 6)}-${at.slice(6, 8)}`,
    `${at.slice(8, 10)}:${at.slice(10, 12)}`,
  ];
}

function readBill(source: Node, issuer: string, issuedOn: string) {
  const id = child(source, "Bol_id") ?? malformed("Falta «Bol_id».");
  const nature = required(id, "Bol_nature");
  if (nature !== "23")
    malformed(
      `El conocimiento ${required(id, "Bol_reference")} es de ${natures[nature as keyof typeof natures] ?? "otra naturaleza"}: aquí solo se cargan los de importación.`,
    );
  const goods = child(source, "Goods_segment") ?? malformed("Falta «Goods_segment»."); // prettier-ignore
  return {
    number: required(id, "Bol_reference"),
    issuer,
    issuedOn,
    consignee: required(source, "Traders_segment", "Consignee", "Consignee_name"), // prettier-ignore
    taxId: required(source, "Traders_segment", "Consignee", "Consignee_code"),
    goods: required(goods, "Goods_description").slice(0, 180),
    packages: required(goods, "Number_of_packages"),
    uom: required(goods, "Package_type_code"),
    weight: required(goods, "Gross_mass"),
    containers: all(source, "ctn_segment").map((unit) => ({
      number: required(unit, "Ctn_reference"),
      seal: required(unit, "Marks1"),
      weight: required(unit, "Goods_weight"),
      isoType: optional(unit, "Type_of_container"),
    })),
  };
}
export function readManifest(source: string) {
  const root = readXml(source);
  if (root.name !== "Awmds") malformed("Se espera un manifiesto «Awmds».");
  const general = child(root, "General_segment") ?? malformed("Falta «General_segment»."); // prettier-ignore
  const transport = child(general, "Transport_information") ?? malformed("Falta «Transport_information»."); // prettier-ignore
  const code = required(transport, "Mode_of_transport_code");
  const mode = Object.keys(modes).find((key) => modes[key] === code);
  if (!mode) malformed("El modo de transporte no es marítimo, aéreo ni terrestre."); // prettier-ignore
  const at = (tag: string) => required(general, "General_segment_id", tag);
  const departure = at("Date_of_departure");
  const arrival = at("Date_of_arrival"),
    time = optional(general, "General_segment_id", "Time_of_arrival") ?? "00:00"; // prettier-ignore
  const bills = all(root, "Bol_segment").map((item) =>
    readBill(item, required(transport, "Carrier", "Carrier_name"), departure),
  );
  const declared = required(general, "Totals_segment", "Total_number_of_bols");
  if (Number(declared) !== bills.length)
    malformed(`El archivo declara ${declared} conocimientos y trae ${bills.length}.`); // prettier-ignore
  const packages = required(general, "Totals_segment", "Total_number_of_packages"); // prettier-ignore
  const weight = required(general, "Totals_segment", "Total_gross_mass");
  if (
    Number(packages) !== Number(total(bills.map((b) => b.packages))) ||
    Number(weight) !== Number(total(bills.map((b) => b.weight)))
  )
    malformed("Los totales no coinciden con la suma de los conocimientos.");
  return {
    manifest: {
      mode,
      office: at("Customs_office_code"),
      vehicle: required(transport, "Identity_of_transporter"),
      imo: optional(transport, "Registration_number_of_transport_code"),
      flag: required(transport, "Nationality_of_transporter_code"),
      voyage: at("Voyage_number"),
      master: optional(transport, "Master_information"),
      loading: required(general, "Load_unload_place", "Place_of_departure_code"), // prettier-ignore
      discharge: required(general, "Load_unload_place", "Place_of_destination_code"), // prettier-ignore
      eta: `${arrival}T${time.slice(0, 5)}:00-04:00`,
      packages,
      weight,
    },
    bills,
  };
}
export function readHouses(source: string, issuer: string) {
  const root = readXml(source);
  if (root.name !== "Awbolds") malformed("Se espera una desagrupación «Awbolds»."); // prettier-ignore
  const bills = all(root, "Bol_segment").map((item) =>
    readBill(item, issuer, required(root, "Master_bol", "Date_of_departure")),
  );
  if (!bills.length) malformed("El archivo no trae conocimientos.");
  return {
    master: required(root, "Master_bol", "Reference_number"),
    voyage: required(root, "Master_bol", "Voyage_number"),
    bills,
  };
}

export interface Declaration {
  flow: "I" | "E";
  office: string;
  officeName: string;
  type: string;
  manifest: string | null;
  registry: string | null;
  registeredOn: string | null;
  exporter: string;
  consignee: string;
  consigneeTax: string;
  declarant: string;
  declarantTax: string;
  origin: string;
  provenance: string;
  incoterm: string;
  currency: string;
  rate: string | null;
  packages: string;
  weight: string;
  vehicle: string | null;
  loading: string;
  fob: string;
  freight: string;
  insurance: string;
  method: string;
  lines: {
    description: string;
    tariff: string;
    quantity: string;
    uom: string;
    weight: string;
    fob: string;
    freight: string;
    insurance: string;
  }[];
  bill: string;
  bultos: string;
  taxes: { concept: string; base: string; rate: string | null; amount: string }[]; // prettier-ignore
}
const money = (tag: string, amount: string, d: Declaration) =>
  node(tag, [
    node("Amount_national_currency", d.rate ? (Number(amount) * Number(d.rate)).toFixed(2) : ""), // prettier-ignore
    node("Amount_foreign_currency", number(amount)),
    node("Currency_code", d.currency),
    node("Currency_rate", d.rate),
  ]);
export function writeDeclaration(d: Declaration) {
  const cif = total([d.fob, d.freight, d.insurance]);
  return document(
    node("ASYCUDA", [
      node("Property", [
        node("Sad_flow", d.flow),
        node("Forms", [
          node("Number_of_the_form", 1),
          node("Total_number_of_forms", 1),
        ]),
        node("Nbers", [
          node("Number_of_loading_lists", 0),
          node("Total_number_of_items", d.lines.length),
          node("Total_number_of_packages", number(d.packages)),
        ]),
        node("Date_of_declaration", d.registeredOn),
      ]),
      node("Identification", [
        node("Office_segment", [
          node("Customs_clearance_office_code", d.office),
          node("Customs_Clearance_office_name", d.officeName),
        ]),
        node("Type", [
          node("Type_of_declaration", d.flow === "I" ? "IM" : "EX"),
          node("Declaration_gen_procedure_code", d.type),
        ]),
        node("Manifest_reference_number", d.manifest),
        node("Registration", [
          node("Number", d.registry),
          node("Date", d.registeredOn),
        ]),
      ]),
      node("Traders", [
        node("Exporter", [node("Exporter_name", d.exporter)]),
        node("Consignee", [
          node("Consignee_code", d.consigneeTax),
          node("Consignee_name", d.consignee),
        ]),
      ]),
      node("Declarant", [
        node("Declarant_code", d.declarantTax),
        node("Declarant_name", d.declarant),
      ]),
      node("General_information", [
        node("Country", [
          node("Trading_country", d.provenance),
          node("Export", [node("Export_country_code", d.provenance)]),
          node("Country_of_origin_name", d.origin),
        ]),
      ]),
      node("Transport", [
        node("Means_of_transport", [
          node("Departure_arrival_information", [node("Identity", d.vehicle)]),
        ]),
        node("Delivery_terms", [node("Code", d.incoterm)]),
        node("Border_office", [node("Code", d.office)]),
        node("Place_of_loading", [node("Code", d.loading)]),
      ]),
      node("Valuation", [
        node("Weight", [node("Gross_weight", number(d.weight))]),
        node("Total_CIF", cif),
        money("Gs_Invoice", d.fob, d),
        money("Gs_external_freight", d.freight, d),
        money("Gs_insurance", d.insurance, d),
        node("Total", [
          node("Total_invoice", number(d.fob)),
          node("Total_weight", number(d.weight)),
        ]),
      ]),
      ...d.lines.map((line, index) =>
        node("Item", [
          node("Packages", [
            node("Number_of_packages", index ? 0 : number(d.packages)),
            node("Marks1_of_packages", "S/M"),
            node("Kind_of_packages_code", d.bultos),
          ]),
          node("Tarification", [
            node("HScode", [
              node("Commodity_code", line.tariff.slice(0, 8)),
              node("Precision_1", line.tariff.slice(8)),
            ]),
            node("Supplementary_unit", [
              node("Suppplementary_unit_code", line.uom),
              node("Suppplementary_unit_quantity", number(line.quantity)),
            ]),
            node("Item_price", number(line.fob)),
            node("Valuation_method_code", d.method),
          ]),
          node("Goods_description", [
            node("Country_of_origin_code", d.origin),
            node("Description_of_goods", line.description),
          ]),
          node("Previous_doc", [node("Summary_declaration", d.bill)]),
          // La liquidación es de toda la declaración: va en el primer artículo.
          ...(index
            ? []
            : [
                node(
                  "Taxation",
                  d.taxes.map((tax) =>
                    node("Taxation_line", [
                      node("Duty_tax_code", tax.concept),
                      node("Duty_tax_Base", number(tax.base)),
                      node("Duty_tax_rate", tax.rate ? number(tax.rate) : ""),
                      node("Duty_tax_amount", number(tax.amount)),
                    ]),
                  ),
                ),
              ]),
          node("Valuation_item", [
            node("Weight_itm", [node("Gross_weight_itm", number(line.weight))]),
            node("Total_CIF_itm", total([line.fob, line.freight, line.insurance])), // prettier-ignore
            money("Item_Invoice", line.fob, d),
            money("item_external_freight", line.freight, d),
            money("item_insurance", line.insurance, d),
          ]),
        ]),
      ),
    ]),
  );
}
