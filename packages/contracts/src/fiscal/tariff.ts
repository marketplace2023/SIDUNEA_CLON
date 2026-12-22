import { z } from "zod";
import { uuidSchema as id } from "../common/ids.js";
import { sessionParams } from "../identity/auth.js";

/** Secciones del Sistema Armonizado: título y capítulos que agrupan. El 77 está reservado y no tiene título. */
export const sections = [
  ["I", "Animales vivos y productos del reino animal", 1, 5],
  ["II", "Productos del reino vegetal", 6, 14],
  ["III", "Grasas y aceites", 15, 15],
  ["IV", "Alimentos, bebidas y tabaco", 16, 24],
  ["V", "Productos minerales", 25, 27],
  ["VI", "Productos químicos", 28, 38],
  ["VII", "Plástico y caucho", 39, 40],
  ["VIII", "Pieles, cueros y sus manufacturas", 41, 43],
  ["IX", "Madera, corcho y cestería", 44, 46],
  ["X", "Pasta de madera, papel y cartón", 47, 49],
  ["XI", "Materias textiles y sus manufacturas", 50, 63],
  ["XII", "Calzado, sombreros, paraguas y artículos similares", 64, 67],
  ["XIII", "Manufacturas de piedra, cerámica y vidrio", 68, 70],
  ["XIV", "Perlas, piedras y metales preciosos", 71, 71],
  ["XV", "Metales comunes y sus manufacturas", 72, 83],
  ["XVI", "Máquinas y material eléctrico", 84, 85],
  ["XVII", "Material de transporte", 86, 89],
  ["XVIII", "Instrumentos de precisión, relojería y música", 90, 92],
  ["XIX", "Armas y municiones", 93, 93],
  ["XX", "Mercancías y productos diversos", 94, 96],
  ["XXI", "Objetos de arte y antigüedades", 97, 97],
] as const;
export const chapters: Readonly<Record<string, string>> = {
  "01": "Animales vivos",
  "02": "Carne y despojos comestibles",
  "03": "Pescados, crustáceos y moluscos",
  "04": "Leche, huevos, miel y otros productos de origen animal",
  "05": "Los demás productos de origen animal",
  "06": "Plantas vivas y floricultura",
  "07": "Hortalizas, raíces y tubérculos alimenticios",
  "08": "Frutas y frutos comestibles",
  "09": "Café, té, yerba mate y especias",
  "10": "Cereales",
  "11": "Productos de la molinería",
  "12": "Semillas y frutos oleaginosos, plantas medicinales y forrajes",
  "13": "Gomas, resinas y extractos vegetales",
  "14": "Materias trenzables y demás productos vegetales",
  "15": "Grasas y aceites",
  "16": "Preparaciones de carne, pescado o crustáceos",
  "17": "Azúcares y artículos de confitería",
  "18": "Cacao y sus preparaciones",
  "19": "Preparaciones de cereales, harina o leche; pastelería",
  "20": "Preparaciones de hortalizas y frutas",
  "21": "Preparaciones alimenticias diversas",
  "22": "Bebidas, líquidos alcohólicos y vinagre",
  "23": "Residuos de la industria alimentaria y alimentos para animales",
  "24": "Tabaco y sucedáneos",
  "25": "Sal, azufre, tierras, piedras, yesos, cales y cementos",
  "26": "Minerales metalíferos, escorias y cenizas",
  "27": "Combustibles y aceites minerales",
  "28": "Productos químicos inorgánicos",
  "29": "Productos químicos orgánicos",
  "30": "Productos farmacéuticos",
  "31": "Abonos",
  "32": "Extractos curtientes, colorantes, pinturas y tintas",
  "33": "Aceites esenciales, perfumería y cosméticos",
  "34": "Jabones, ceras, velas y preparaciones de limpieza",
  "35": "Materias albuminoideas, colas y enzimas",
  "36": "Pólvoras, explosivos y fósforos",
  "37": "Productos fotográficos o cinematográficos",
  "38": "Productos diversos de la industria química",
  "39": "Plástico y sus manufacturas",
  "40": "Caucho y sus manufacturas",
  "41": "Pieles y cueros en bruto o curtidos",
  "42": "Manufacturas de cuero, artículos de viaje y bolsos",
  "43": "Peletería y sus confecciones",
  "44": "Madera y sus manufacturas",
  "45": "Corcho y sus manufacturas",
  "46": "Manufacturas de espartería o cestería",
  "47": "Pasta de madera y papel para reciclar",
  "48": "Papel y cartón",
  "49": "Productos editoriales e impresos",
  "50": "Seda",
  "51": "Lana, pelo e hilados de crin",
  "52": "Algodón",
  "53": "Las demás fibras textiles vegetales",
  "54": "Filamentos sintéticos o artificiales",
  "55": "Fibras sintéticas o artificiales discontinuas",
  "56": "Guata, fieltro, cordeles, cuerdas y redes",
  "57": "Alfombras",
  "58": "Tejidos especiales, encajes y bordados",
  "59": "Telas impregnadas o recubiertas",
  "60": "Tejidos de punto",
  "61": "Prendas de vestir de punto",
  "62": "Prendas de vestir, excepto las de punto",
  "63": "Los demás artículos textiles confeccionados",
  "64": "Calzado",
  "65": "Sombreros y demás tocados",
  "66": "Paraguas, sombrillas y bastones",
  "67": "Plumas, flores artificiales y manufacturas de cabello",
  "68": "Manufacturas de piedra, yeso, cemento o mica",
  "69": "Productos cerámicos",
  "70": "Vidrio y sus manufacturas",
  "71": "Perlas, piedras y metales preciosos; bisutería y monedas",
  "72": "Fundición, hierro y acero",
  "73": "Manufacturas de fundición, hierro o acero",
  "74": "Cobre y sus manufacturas",
  "75": "Níquel y sus manufacturas",
  "76": "Aluminio y sus manufacturas",
  "78": "Plomo y sus manufacturas",
  "79": "Cinc y sus manufacturas",
  "80": "Estaño y sus manufacturas",
  "81": "Los demás metales comunes",
  "82": "Herramientas, cuchillería y cubiertos",
  "83": "Manufacturas diversas de metal común",
  "84": "Máquinas, aparatos mecánicos y sus partes",
  "85": "Máquinas y material eléctrico",
  "86": "Material para vías férreas",
  "87": "Vehículos automóviles, tractores y velocípedos",
  "88": "Aeronaves y vehículos espaciales",
  "89": "Barcos y demás artefactos flotantes",
  "90": "Instrumentos de óptica, medida y medicina",
  "91": "Relojería",
  "92": "Instrumentos musicales",
  "93": "Armas y municiones",
  "94": "Muebles, colchones, lámparas y construcciones prefabricadas",
  "95": "Juguetes, juegos y artículos deportivos",
  "96": "Manufacturas diversas",
  "97": "Objetos de arte, colección y antigüedades",
};

export const tariffLine = z.strictObject({
  code: z.string().regex(/^\d{2}(\d{2}){0,4}$/),
  description: z.string().trim().min(1).max(1000),
  unit: z.string().trim().min(1).max(20).optional(),
  /** Porcentaje ad valorem. Sin tarifa propia, la partida toma la del nivel superior. */
  rate: z
    .string()
    .regex(/^\d{1,3}(\.\d{1,6})?$/)
    .optional(),
});
export type TariffLine = z.output<typeof tariffLine>;
export const maxLines = 1000;
export const editionInput = z
  .strictObject({
    name: z.string().trim().min(3).max(160),
    source: z.string().trim().min(5).max(1200),
    from: z.iso.date(),
    until: z.iso.date().optional(),
  })
  .refine((b) => !b.until || b.until >= b.from);
export const linesInput = z.strictObject({
  lines: z.array(tariffLine).min(1).max(maxLines),
});
export const edition = z.object({
  id,
  name: z.string(),
  source: z.string(),
  from: z.string(),
  until: z.string().nullable(),
  status: z.enum(["borrador", "vigente", "reemplazada"]),
  lines: z.number(),
  mine: z.boolean(),
});
export type Edition = z.output<typeof edition>;
export const editionList = z.object({ editions: z.array(edition) });
export const saved = z.object({ id });
export const tariffQuery = z.object({
  /** Almacén que publica el arancel. */
  org: id.optional(),
  /** Código, parte del código o palabras de la descripción. */
  q: z.string().trim().max(80).optional(),
  chapter: z
    .string()
    .regex(/^\d{2}$/)
    .optional(),
  after: z
    .string()
    .regex(/^\d{2,10}$/)
    .optional(),
});
export const tariffPage = z.object({
  publishers: z.array(z.object({ id, name: z.string() })),
  edition: z
    .object({
      org: id,
      name: z.string(),
      source: z.string(),
      from: z.string(),
      until: z.string().nullable(),
    })
    .nullable(),
  /** Capítulos que tienen partidas en esta edición. */
  chapters: z.array(z.string()),
  items: z.array(
    z.object({
      code: z.string(),
      description: z.string(),
      unit: z.string().nullable(),
      rate: z.string().nullable(),
      /** Código del que se toma la tarifa cuando la partida no tiene la suya. */
      inherited: z.string().nullable(),
    }),
  ),
  next: z.string().nullable(),
});
export type TariffPage = z.output<typeof tariffPage>;

/** Lee un CSV «código;descripción;unidad;tarifa». Acepta puntos en el código, coma decimal y el signo %. */
export function readTariffFile(text: string) {
  const lines: TariffLine[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  const rows = text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  const head = rows.find((row) => row.trim()) ?? "";
  const separator =
    [";", "\t", ","].find((mark) => cells(head, mark).length > 1) ?? ";";
  rows.forEach((row, index) => {
    if (!row.trim()) return;
    const [code = "", description = "", unit = "", rate = ""] = cells(
      row,
      separator,
    );
    if (index === rows.indexOf(head) && !/\d/.test(code)) return;
    const result = tariffLine.safeParse({
      code: code.replace(/[.\s]/g, ""),
      description,
      unit: unit || undefined,
      rate: rate.replace("%", "").replace(",", ".").trim() || undefined,
    });
    const place = `Línea ${index + 1}`;
    if (!result.success)
      errors.push(
        `${place}: revisa ${[...new Set(result.error.issues.map((issue) => names[String(issue.path[0])]))].join(", ")}.`,
      );
    else if (seen.has(result.data.code))
      errors.push(`${place}: el código ${result.data.code} está repetido.`);
    else {
      seen.add(result.data.code);
      lines.push(result.data);
    }
  });
  return { lines, errors };
}
const names: Record<string, string> = {
  code: "el código",
  description: "la descripción",
  unit: "la unidad",
  rate: "la tarifa",
};
function cells(row: string, separator: string) {
  const result: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < row.length; i++) {
    const char = row[i]!;
    if (char === '"') {
      if (quoted && row[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (char === separator && !quoted) {
      result.push(cell.trim());
      cell = "";
    } else cell += char;
  }
  return [...result, cell.trim()];
}

const draft = { access: "permission", permission: "fiscal.rule.draft" } as const; // prettier-ignore
const errors = [400, 401, 403, 404, 409, 422] as const;
export const tariffRoutes = [
  {
    method: "get",
    access: "public",
    status: 200,
    path: "/v1/fiscal/tariff",
    query: tariffQuery,
    response: tariffPage,
    errors: [400],
  },
  {
    method: "get",
    access: "permission",
    permission: "fiscal.record.read",
    status: 200,
    path: "/v1/fiscal/tariff-editions",
    response: editionList,
    errors: [401, 403],
  },
  {
    ...draft,
    method: "post",
    status: 201,
    path: "/v1/fiscal/tariff-editions",
    request: editionInput,
    response: saved,
    errors,
  },
  {
    ...draft,
    method: "post",
    status: 201,
    path: "/v1/fiscal/tariff-editions/{id}/lines",
    params: sessionParams,
    request: linesInput,
    response: saved,
    errors,
  },
  {
    ...draft,
    method: "delete",
    status: 200,
    path: "/v1/fiscal/tariff-editions/{id}",
    params: sessionParams,
    response: saved,
    errors,
  },
  {
    method: "post",
    access: "permission",
    permission: "fiscal.rule.approve",
    status: 201,
    path: "/v1/fiscal/tariff-editions/{id}/publish",
    params: sessionParams,
    response: saved,
    errors,
  },
] as const;
