import { malformed, type Envelope } from "./envelope.js";

/** Un segmento: etiqueta y elementos. Un elemento compuesto es una lista. */
export type Segment = [string, ...(string | (string | number)[] | number)[]];

const escape = (value: string | number) =>
  String(value)
    .replace(/[\r\n]+/g, " ")
    .replace(/[?+:']/g, "?$&");
// Quita los separadores finales vacíos, pero no un signo que pertenece al dato (?: o ?+).
const write = ([tag, ...elements]: Segment) =>
  [
    tag,
    ...elements.map((element) =>
      (Array.isArray(element) ? element : [element])
        .map(escape)
        .join(":")
        .replace(/(?<!\?):+$/, ""),
    ),
  ]
    .join("+")
    .replace(/(?<!\?)\++$/, "") + "'";

const party = (id: string) => id.replace(/[^A-Za-z0-9]/g, "").slice(0, 35);

/** Escribe un intercambio con un solo mensaje. */
export function edifact(
  envelope: Envelope,
  type: string,
  release: string,
  body: Segment[],
) {
  const control = envelope.reference.slice(-14);
  const message: Segment[] = [
    ["UNH", control, [type, "D", release, "UN"]],
    ...body,
  ];
  message.push(["UNT", message.length + 1, control]);
  return (
    [
      [
        "UNB",
        ["UNOC", 3],
        party(envelope.from),
        party(envelope.to),
        [envelope.at.slice(2, 8), envelope.at.slice(8, 12)],
        control,
      ],
      ...message,
      ["UNZ", 1, control],
    ] as Segment[]
  )
    .map(write)
    .join("\n");
}

/** Lee los segmentos y comprueba el sobre: un mensaje, su referencia y sus conteos. */
export function readEdifact(message: string) {
  const advice = message.startsWith("UNA") ? message.slice(3, 9) : ":+.? '";
  const [component, element, decimal, release, reserved, end] = advice;
  if (
    advice.length !== 6 ||
    new Set(advice).size !== 6 ||
    reserved !== " " ||
    ![".", ","].includes(decimal ?? "") ||
    /[A-Za-z\d\s]/.test(component! + element! + release! + end!)
  )
    malformed("El encabezado UNA no define separadores compatibles.");
  const segments: string[][][] = [];
  let parts: string[] = [];
  let fields: string[][] = [];
  let value = "";
  let escaped = false;
  for (
    let index = message.startsWith("UNA") ? 9 : 0;
    index < message.length;
    index += 1
  ) {
    const char = message[index]!;
    if (escaped) {
      value += char;
      escaped = false;
    } else if (char === release) escaped = true;
    else if (char === component) {
      parts.push(value);
      value = "";
    } else if (char === element || char === end) {
      fields.push([...parts, value]);
      parts = [];
      value = "";
      if (char === end) {
        const tag = fields[0]?.[0]?.trim() ?? "";
        if (!/^[A-Z]{3}$/.test(tag) || fields[0]?.length !== 1)
          malformed("Se encontró un segmento EDIFACT inválido.");
        fields[0]![0] = tag;
        segments.push(fields);
        fields = [];
      }
    } else value += char;
  }
  if (escaped || parts.length || fields.length || value.trim())
    malformed("El último segmento EDIFACT está incompleto.");
  const first = segments[0],
    last = segments.at(-1),
    body = segments.slice(1, -1),
    header = body[0],
    trailer = body.at(-1);
  if (
    first?.[0]?.[0] !== "UNB" ||
    last?.[0]?.[0] !== "UNZ" ||
    last[1]?.[0] !== "1" ||
    !first[5]?.[0] ||
    first[5][0] !== last[2]?.[0]
  )
    malformed("La referencia o el conteo del intercambio UNB/UNZ no coincide.");
  if (
    header?.[0]?.[0] !== "UNH" ||
    trailer?.[0]?.[0] !== "UNT" ||
    trailer[1]?.[0] !== String(body.length) ||
    trailer[2]?.[0] !== header[1]?.[0] ||
    body
      .slice(1, -1)
      .some((s) => ["UNB", "UNH", "UNT", "UNZ"].includes(s[0]![0]!))
  )
    malformed(
      "El archivo debe contener un solo mensaje con referencia y conteo UNT correctos.",
    );
  return { type: header[2]?.[0] ?? "", segments: body.slice(1, -1) };
}
