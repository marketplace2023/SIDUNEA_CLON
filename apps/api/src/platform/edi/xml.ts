import { malformed } from "./envelope.js";

export interface Node {
  name: string;
  text: string;
  children: Node[];
}
const entities: Record<string, string> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
};
const escape = (value: string) =>
  value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/[<>&"']/g, (char) => {
      const name = Object.keys(entities).find((key) => entities[key] === char);
      return "&" + name + ";";
    });

type Content = string | number | null | undefined | string[];
/** Escribe un nodo. Sin contenido queda vacío, como en los archivos de ASYCUDA. */
export function node(name: string, content?: Content): string {
  if (Array.isArray(content))
    return `<${name}>\n${content.filter(Boolean).join("\n")}\n</${name}>`;
  const text = escape(String(content ?? ""));
  return text ? `<${name}>${text}</${name}>` : `<${name}/>`;
}
export const document = (root: string) =>
  '<?xml version="1.0" encoding="UTF-8"?>\n' + root + "\n";

const limits = { depth: 20, nodes: 50_000 };
/** Lector estricto: elementos y texto. Rechaza DTD, entidades propias e instrucciones, por donde entran los ataques XML. */
export function readXml(source: string): Node {
  const text = source.replace(/^\uFEFF/, "").trim();
  const root: Node = { name: "", text: "", children: [] };
  const open = [root];
  const token =
    /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?xml\s[^?]*\?>|<(\/?)([A-Za-z_][\w.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|([^<]+)/y;
  let count = 0;
  while (token.lastIndex < text.length) {
    const at = token.lastIndex;
    const found = token.exec(text);
    if (!found || (found[0].startsWith("<?") && at > 0))
      malformed(
        "El XML no está bien formado o usa una declaración no admitida.",
      );
    const parent = open.at(-1)!;
    const [, data, closing, name, , single, words] = found;
    if (data !== undefined) parent.text += data;
    else if (words !== undefined)
      parent.text += words.replace(
        /&(?:#(\d{1,7})|#x([\da-fA-F]{1,6})|(\w+));|&/g,
        (_all, decimal?: string, hex?: string, entity?: string) => {
          const code = decimal ? Number(decimal) : hex ? parseInt(hex, 16) : 0;
          if (code && code <= 0x10ffff) return String.fromCodePoint(code);
          return (
            entities[entity ?? ""] ??
            malformed("El XML usa una entidad no admitida.")
          );
        },
      );
    else if (name && closing) {
      if (open.length < 2 || parent.name !== name)
        malformed(`La etiqueta «${name}» no cierra la que está abierta.`);
      parent.text = parent.text.trim();
      open.pop();
    } else if (name) {
      const child: Node = { name, text: "", children: [] };
      parent.children.push(child);
      count += 1;
      if (count > limits.nodes || open.length > limits.depth)
        malformed("El XML es demasiado grande.");
      if (!single) open.push(child);
    }
  }
  if (open.length !== 1 || root.children.length !== 1 || root.text.trim())
    malformed("El XML debe tener un solo elemento principal, bien cerrado.");
  return root.children[0]!;
}
export const child = (parent: Node | undefined, name: string) =>
  parent?.children.find((item) => item.name === name);
export const all = (parent: Node, name: string) =>
  parent.children.filter((item) => item.name === name);
/** Texto obligatorio de una ruta. */
export function required(parent: Node, ...path: string[]) {
  let current: Node | undefined = parent;
  for (const name of path) current = child(current, name);
  if (!current?.text) malformed(`Falta el dato «${path.join("/")}».`);
  return current.text;
}
export function optional(parent: Node, ...path: string[]) {
  let current: Node | undefined = parent;
  for (const name of path) current = child(current, name);
  return current?.text || undefined;
}
