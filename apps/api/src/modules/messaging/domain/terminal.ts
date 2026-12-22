import { stamp, type Envelope } from "../../../platform/edi/envelope.js";
import { edifact, type Segment } from "../../../platform/edi/edifact.js";

/**
 * Mensajes EDIFACT entre naviera, terminal y aduana.
 * Estructura y códigos según las guías de Luka Koper (COPRAR), SARS (CALINF), DAKOSY (COARRI) y los directorios D.95B y D.96B.
 */
export type Operation = "descarga" | "carga";
export interface Call {
  manifestId: string | null;
  imo: string;
  name: string;
  flag: string;
  voyage: string;
  length: string;
  draft: string;
  eta: string;
  etd: string;
}
export interface Unit {
  number: string;
  isoType: string;
  seal: string;
  /** Conocimiento en la descarga; reserva en la carga. */
  bl: string;
}
export interface ListedUnit extends Unit {
  cargoClass: string;
  weight: string | null;
}
export interface MovedUnit extends Unit {
  at: string;
}

// Función 9: original. 5: sustituye al envío anterior del mismo asunto.
const purpose = (e: Envelope) => (e.replaces ? 5 : 9);
const issued = (e: Envelope): Segment => ["DTM", [137, e.at, 203]];
const vessel = (voyage: string, imo: string, name: string): Segment => [
  "TDT", 20, voyage, 1, "", "", "", "", [imo, 146, "", name],
]; // prettier-ignore
const unit = (
  item: { number: string; isoType: string },
  status: 2 | 3,
): Segment => ["EQD", "CN", item.number, [item.isoType, 102, 5], "", status, 5];

export function calinf(call: Call, terminal: string) {
  return (e: Envelope) =>
    edifact(e, "CALINF", "96B", [
      ["BGM", [96, "", "", "SCH"], e.reference, purpose(e)],
      issued(e),
      // Eslora y calado en metros. Van como texto: ninguna guía consultada fija un código para medidas del buque.
      ["FTX", "AAI", "", "", ["ESLORA " + call.length, "CALADO " + call.draft]],
      ["NAD", "CA", e.from],
      vessel(call.voyage, call.imo, call.name),
      ["LOC", 153, terminal],
      ["DTM", [132, stamp(call.eta), 203]],
      ["DTM", [133, stamp(call.etd), 203]],
    ]);
}
export function coprar(
  operation: Operation,
  call: Pick<Call, "imo" | "name" | "voyage">,
  units: ListedUnit[],
) {
  const loading = operation === "carga";
  return (e: Envelope) =>
    edifact(e, "COPRAR", "95B", [
      [
        "BGM",
        [loading ? 45 : 43, "", "", loading ? "LOADING ORDER" : "DISCHARGE ORDER"], // prettier-ignore
        e.reference,
        purpose(e),
      ],
      vessel(call.voyage, call.imo, call.name),
      ["RFF", ["VON", call.voyage]],
      ["NAD", "CA", e.from],
      ...units.flatMap((item): Segment[] => [
        unit(item, loading ? 2 : 3),
        ["RFF", [loading ? "BN" : "BM", item.bl]],
        ...(item.weight
          ? ([["MEA", "AAE", "G", ["KGM", item.weight]]] as Segment[])
          : []),
        ["SEL", item.seal, "CA"],
        ["FTX", "AAA", "", "", item.cargoClass],
      ]),
      ["CNT", [16, units.length]],
    ]);
}
export function coarri(
  operation: Operation,
  call: Pick<Call, "imo" | "name" | "voyage">,
  units: MovedUnit[],
) {
  const loading = operation === "carga";
  return (e: Envelope) =>
    edifact(e, "COARRI", "95B", [
      ["BGM", loading ? 270 : 98, e.reference, purpose(e)],
      vessel(call.voyage, call.imo, call.name),
      ["RFF", ["VON", call.voyage]],
      ["NAD", "CA", e.to],
      ...units.flatMap((item): Segment[] => [
        unit(item, loading ? 2 : 3),
        ["RFF", [loading ? "BN" : "BM", item.bl]],
        ["DTM", [203, stamp(item.at), 203]],
        ["SEL", item.seal, "CA"],
      ]),
      ["CNT", [16, units.length]],
    ]);
}
export function codeco(movement: {
  entering: boolean;
  container: string;
  isoType: string;
  terminal: string;
  at: string;
  seal: string;
  plate: string;
  /** Peso bruto verificado del contenedor: la diferencia entre las dos pesadas. */
  vgm: string;
}) {
  return (e: Envelope) =>
    edifact(e, "CODECO", "95B", [
      ["BGM", movement.entering ? 34 : 36, e.reference, purpose(e)],
      ["EQD", "CN", movement.container, [movement.isoType, 102, 5]],
      ["DTM", [7, stamp(movement.at), 203]],
      ["LOC", 165, "", [movement.terminal, "TER", "ZZZ"]],
      ["MEA", "AAE", "VGM", ["KGM", movement.vgm]],
      ["SEL", movement.seal],
      ["TDT", 1, "", 3, 31, "", "", "", movement.plate],
      ["CNT", [16, 1]],
    ]);
}
export function cusres(release: {
  pass: string;
  registry: string | null;
  bill: string;
  packages: string;
  containers: string[];
}) {
  return (e: Envelope) =>
    edifact(e, "CUSRES", "95B", [
      ["BGM", 961, e.reference, purpose(e)],
      issued(e),
      [
        "FTX",
        "AAI",
        "",
        "",
        [
          "LEVANTE AUTORIZADO",
          "PASE " + release.pass,
          "MANIFIESTO " + (release.registry ?? "SIN REGISTRO"),
          "BULTOS " + release.packages,
        ],
      ],
      ...release.containers.map((item): Segment => ["EQD", "CN", item]),
      ["RFF", ["BM", release.bill]],
    ]);
}
