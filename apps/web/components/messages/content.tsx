const names: Record<string, string> = {
  imo: "IMO",
  name: "Buque",
  flag: "Bandera",
  voyage: "Viaje",
  length: "Eslora (m)",
  draft: "Calado (m)",
  eta: "Llegada estimada",
  etd: "Salida estimada",
  operation: "Operación",
  number: "Número",
  isoType: "Tipo ISO",
  cargoClass: "Clase",
  seal: "Precinto",
  bl: "BL o reserva",
  at: "Hora",
  container: "Contenedor",
  plate: "Placa",
  vgm: "Peso verificado (kg)",
  pass: "Pase de salida",
  registry: "Manifiesto",
  bill: "Conocimiento",
  packages: "Bultos",
  weight: "Peso (kg)",
  code: "Documento",
  order: "Orden",
  contract: "Contrato",
  warehouse: "Almacén",
  depositor: "Depositante",
  shipment: "Documento de transporte",
  act: "Acta",
  deliveredOn: "Entregado el",
  deliveredTo: "Recibió",
  custody: "Custodia",
  description: "Descripción",
  uom: "Unidad",
  expected: "Esperado",
  received: "Recibido",
  damaged: "Dañado",
  quantity: "Cantidad",
  onHand: "Existencia",
  reserved: "Reservado",
  issuedOn: "Emitida el",
  dueOn: "Vence el",
  currency: "Moneda",
  price: "Precio",
  tax: "Impuesto",
  total: "Total",
  seller: "Vende",
  buyer: "Compra",
  origin: "Origen",
  expectedAt: "Llega",
  blReference: "BL",
  pending: "Faltan",
  containers: "Contenedores",
  lines: "Renglones",
};
type Row = Record<string, unknown>;

export const moment = (value: string) =>
  new Date(value).toLocaleString("es-VE", {
    timeZone: "America/Caracas",
    dateStyle: "short",
    timeStyle: "short",
  });
function show(value: unknown): string {
  if (Array.isArray(value)) return value.map(show).join(", ") || "Ninguno";
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) return moment(text);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text))
    return text.split("-").reverse().join("/");
  return /^-?\d+\.\d+$/.test(text)
    ? Number(text).toLocaleString("es-VE", { maximumFractionDigits: 6 })
    : text;
}
const isTable = (value: unknown): value is Row[] =>
  Array.isArray(value) && typeof value[0] === "object";
const filled = (value: unknown) =>
  value !== null && value !== undefined && value !== "";

/** Los mismos datos que lleva el archivo, en palabras. */
export function Content({ data }: { data: Row }) {
  const known = Object.keys(names).filter((key) => filled(data[key]));
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        {known
          .filter((key) => !isTable(data[key]))
          .map((key) => (
            <div key={key} className="min-w-0">
              <dt className="text-muted-foreground">{names[key]}</dt>
              <dd className="font-medium break-words">{show(data[key])}</dd>
            </div>
          ))}
      </dl>
      {known.map((key) => {
        const rows = data[key];
        if (!isTable(rows)) return null;
        const columns = Object.keys(names).filter((name) =>
          rows.some((row) => filled(row[name])),
        );
        return (
          <div key={key} className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="pb-2 text-left font-semibold">
                {names[key]} ({rows.length})
              </caption>
              <thead className="text-muted-foreground">
                <tr>
                  {columns.map((name) => (
                    <th key={name} className="py-1 pr-4 font-normal">
                      {names[name]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={index} className="border-t">
                    {columns.map((name) => (
                      <td key={name} className="py-1.5 pr-4 tabular-nums">
                        {filled(row[name]) ? show(row[name]) : "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </>
  );
}
