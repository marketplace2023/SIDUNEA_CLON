"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  inputs,
  paths,
  overview,
  type Overview,
} from "@repo/contracts/erp/procurement";
import { saved } from "@repo/contracts/erp/records";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  inputStyle,
  statusText,
  FormError,
} from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";
type Row = Overview["orders"][number];
type Action = keyof typeof inputs;
function choose(label: string, name: string, items: Row[], initial?: string) {
  return (
    <label className="grid gap-1 text-sm font-medium">
      {label}
      <select
        name={name}
        className={inputStyle}
        required
        defaultValue={initial ?? ""}
      >
        <option disabled value="">
          {items.length ? "Selecciona…" : "Sin opciones disponibles"}
        </option>
        {items.map((x) => (
          <option key={x.id} value={x.id}>
            {x.title} {x.currency}
          </option>
        ))}
      </select>
    </label>
  );
}
const field = (
  label: string,
  name: string,
  defaultValue?: string,
  type = "text",
) => <Field required {...{ label, name, type, defaultValue }} />;
const money = (x: Row) => [x.amount, x.currency].join(" ");
function RequestLines() {
  const [ids, set] = useState([1]);
  return (
    <div className="grid gap-3 sm:col-span-2">
      {ids.map((n) => (
        <div
          key={n}
          className="grid items-end gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]"
        >
          {field("Descripción", "description")}
          {field("Cantidad", "quantity")}
          {field("Precio unitario", "price")}
          <Button
            type="button"
            variant="outline"
            disabled={ids.length === 1}
            onClick={() => set(ids.filter((i) => i !== n))}
          >
            Quitar
          </Button>
        </div>
      ))}
      <Button
        type="button"
        disabled={ids.length >= 100}
        variant="outline"
        onClick={() => set([...ids, Math.max(...ids) + 1])}
      >
        Añadir línea
      </Button>
    </div>
  );
}
export function Procurement() {
  const { scope, profile } = usePurchasingScope();
  const can = (p: string) => profile.permissions.includes(p);
  const ledger = can("erp.ledger.read"),
    finance = can("payments.order.prepare"),
    request = can("erp.purchase.request"),
    approve = can("erp.purchase.approve"),
    manage = can("erp.account.manage");
  const enabled = (ledger || request) && !profile.active?.recintoId;
  const [tab, setTab] = useState("Compras");
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...scope, "procurement", ledger],
    enabled,
    staleTime: 0,
    queryFn: ({ signal }) =>
      api(ledger ? paths.overview : paths.mine, { schema: overview, signal }),
  });
  const mutation = useMutation({
    mutationFn: ({
      kind,
      id,
      body,
    }: {
      kind: Action;
      id: string;
      body: object;
      form: HTMLFormElement;
    }) =>
      api(paths[kind].replace(":id", id) as `/v1/${string}`, {
        method: "POST",
        body,
        schema: saved,
      }),
    onSuccess: (_, v) => v.form.reset(),
    onSettled: () => client.invalidateQueries({ queryKey: scope }),
  });
  const [error, setError] = useState("");
  if (!enabled)
    return <p>Selecciona un perfil de organización con acceso a compras.</p>;
  const data = query.data;
  if (!data)
    return query.error ? (
      <FormError error={statusText(query.error)} />
    ) : (
      <p>Cargando compras…</p>
    );
  const doc = (suffix: string) =>
    choose(
      "Documento aprobado",
      "versionId",
      data.documents.filter((x) => x.detail === "AGD-ERP-DOC-INF-" + suffix),
    );
  const center = choose("Centro de costo", "centerId", data.centers);
  const currency = field("Moneda", "currency", "USD");
  const amount = field("Importe", "amount");
  const form = (kind: Action, label: string, children?: ReactNode, id = "") => (
    <form
      aria-label={label}
      className="grid items-end gap-3 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const body: Record<string, unknown> = Object.fromEntries(fields);
        if (kind === "request" || kind === "bill") {
          const names =
            kind === "request"
              ? ["description", "quantity", "price"]
              : ["lineId", "quantity", "price"];
          body.lines = fields
            .getAll("quantity")
            .map((_, i) =>
              Object.fromEntries(names.map((n) => [n, fields.getAll(n)[i]])),
            );
          for (const name of names) delete body[name];
        }
        const parsed = inputs[kind].safeParse(body);
        mutation.reset();
        if (!parsed.success) {
          setError(
            "Revisa los campos y las fechas. Usa punto decimal y hasta dos decimales para importes.",
          );
          return;
        }
        setError("");
        mutation.mutate({ kind, id, body: parsed.data, form });
      }}
    >
      {children}
      <Button type="submit" className="w-fit" disabled={mutation.isPending}>
        {label}
      </Button>
    </form>
  );
  const section = (title: string, children: ReactNode) => (
    <section className="grid gap-4 rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
  const list = (items: Row[], actions?: (x: Row) => ReactNode) =>
    items.length ? (
      items.map((x) => (
        <article key={x.id} className="grid gap-3 border-t pt-4 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <strong>{x.title}</strong>
            <span>
              {money(x)}{" "}
              {x.status && (
                <span className="rounded-md bg-muted px-2 py-1">
                  {x.status}
                </span>
              )}
            </span>
          </div>
          {x.detail && <p className="text-muted-foreground">{x.detail}</p>}
          {actions?.(x)}
        </article>
      ))
    ) : (
      <p className="text-sm text-muted-foreground">Sin registros</p>
    );
  const pending = data.requests.filter(
    (x) =>
      x.status === "solicitada" && !data.orders.some((o) => o.parent === x.id),
  );
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <ModuleTitle>Abastecimiento</ModuleTitle>
        <Button variant="outline" onClick={() => void query.refetch()}>
          Actualizar
        </Button>
      </header>
      {ledger && (
        <nav className="flex flex-wrap gap-2">
          {["Compras", "Pagos", "Presupuesto", "Configuración"].map((x) => (
            <Button
              key={x}
              variant={tab === x ? "default" : "outline"}
              aria-pressed={tab === x}
              onClick={() => {
                setTab(x);
                setError("");
                mutation.reset();
              }}
            >
              {x}
            </Button>
          ))}
        </nav>
      )}
      <div className="sticky top-2 z-10 bg-background">
        <FormError
          error={
            error ||
            (mutation.error
              ? statusText(mutation.error)
              : query.error
                ? statusText(query.error)
                : "")
          }
        />
        {mutation.isSuccess && (
          <p className="rounded-md bg-muted p-3 text-sm" role="status">
            Registro guardado · {mutation.data.status}
          </p>
        )}
      </div>
      {tab === "Compras" && (
        <>
          {request &&
            section(
              "Nueva requisición",
              form(
                "request",
                "Solicitar compra",
                <>
                  {center}
                  {currency}
                  <div className="sm:col-span-2">
                    {field("Justificación", "justification")}
                  </div>
                  <RequestLines />
                </>,
              ),
            )}
          {section(
            "Requisiciones",
            <>
              {list(data.requests)}
              {finance &&
                pending.length > 0 &&
                form(
                  "order",
                  "Preparar orden",
                  <>
                    {choose("Requisición", "requestId", pending)}
                    {choose("Proveedor", "supplierId", data.suppliers)}
                  </>,
                )}
            </>,
          )}
          {section(
            "Órdenes de compra",
            list(data.orders, (o) => {
              const lines = data.lines.filter((l) => l.parent === o.id);
              return (
                <>
                  {lines.map((l) => (
                    <div
                      className="grid gap-2 rounded-md bg-muted/50 p-3"
                      key={l.id}
                    >
                      <p>
                        {l.title} · {l.quantity} × {l.price} · Recibido{" "}
                        {l.received}
                      </p>
                      {request &&
                        o.status === "aprobada" &&
                        l.received !== l.quantity &&
                        form(
                          "receive",
                          "Registrar conformidad",
                          <>
                            <input type="hidden" name="lineId" value={l.id} />
                            {field("Cantidad recibida", "quantity")}
                            {doc("005")}
                          </>,
                          o.id,
                        )}
                    </div>
                  ))}
                  {approve &&
                    o.status === "borrador" &&
                    form("approve", "Aprobar orden", null, o.id)}
                  {finance &&
                    o.status === "recibida" &&
                    !data.bills.some((b) => b.parent === o.id) &&
                    form(
                      "bill",
                      "Registrar factura",
                      <>
                        <input type="hidden" name="orderId" value={o.id} />
                        {choose(
                          "Proveedor facturante",
                          "supplierId",
                          data.suppliers,
                          o.supplier ?? undefined,
                        )}
                        {field("Número de factura", "number")}
                        {field(
                          "Moneda de factura",
                          "currency",
                          o.currency ?? undefined,
                        )}
                        {field("Subtotal", "subtotal")}
                        {field("Impuesto", "tax", "0")}
                        {field("Vencimiento", "dueOn", undefined, "date")}
                        {doc("006")}
                        {lines.map((l) => (
                          <fieldset
                            key={l.id}
                            className="grid gap-2 sm:col-span-2 sm:grid-cols-2"
                          >
                            <legend>{l.title}</legend>
                            <input type="hidden" name="lineId" value={l.id} />
                            {field("Cantidad facturada", "quantity")}
                            {field("Precio facturado", "price")}
                          </fieldset>
                        ))}
                      </>,
                    )}
                </>
              );
            }),
          )}
        </>
      )}

      {tab === "Pagos" && ledger && (
        <>
          {section(
            "Facturas de proveedor",
            list(data.bills, (b) => (
              <>
                {approve &&
                  b.status === "registrada" &&
                  form("approveBill", "Aprobar factura", null, b.id)}
                {finance &&
                  b.status === "aprobada" &&
                  form(
                    "prepare",
                    "Preparar pago",
                    <>
                      <input type="hidden" name="billId" value={b.id} />
                      {amount}
                    </>,
                  )}
              </>
            )),
          )}
          {section(
            "Órdenes de pago",
            <>
              <p className="text-sm text-muted-foreground">
                Otra persona debe autorizar con MFA reciente. Registra el egreso
                solo después de completar el pago en el banco.
              </p>
              {list(data.payments, (p) => (
                <>
                  {can("payments.order.authorize") &&
                    p.status === "preparada" &&
                    form("authorize", "Autorizar pago", null, p.id)}
                  {finance &&
                    p.status === "autorizada" &&
                    form(
                      "execute",
                      "Registrar egreso",
                      <>
                        {choose(
                          "Cuenta bancaria",
                          "bankId",
                          data.banks.filter((a) => a.currency === p.currency),
                        )}
                        {field("Referencia bancaria", "reference")}
                        {field("Fecha de pago", "date", undefined, "date")}
                        {doc("009")}
                      </>,
                      p.id,
                    )}
                </>
              ))}
            </>,
          )}
        </>
      )}
      {tab === "Presupuesto" && ledger && (
        <>
          {manage &&
            section(
              "Nuevo presupuesto",
              form(
                "budget",
                "Guardar presupuesto",
                <>
                  {center}
                  {choose("Cuenta de gasto", "accountId", data.accounts)}
                  {currency}
                  {amount}
                  {field("Desde", "from", undefined, "date")}
                  {field("Hasta", "until", undefined, "date")}
                </>,
              ),
            )}
          {section(
            "Ejecución por centro de costo",
            <>
              <p className="text-sm text-muted-foreground">
                La desviación es el gasto contabilizado menos el presupuesto. Un
                valor positivo indica exceso de gasto.
              </p>
              {list(data.budgets, (b) => (
                <>
                  <div className="grid gap-2 rounded-lg bg-muted p-3 sm:grid-cols-3">
                    <span>Presupuesto {money(b)}</span>
                    <span>
                      Ejecutado {b.actual} {b.currency}
                    </span>
                    <strong
                      className={
                        Number(b.variance) > 0 ? "text-destructive" : ""
                      }
                    >
                      Desviación {b.variance} {b.currency}
                    </strong>
                  </div>
                  {approve &&
                    b.status === "borrador" &&
                    form("approveBudget", "Aprobar presupuesto", null, b.id)}
                </>
              ))}
            </>,
          )}
        </>
      )}
      {tab === "Configuración" && ledger && (
        <>
          {section(
            "Límites por operación",
            <>
              {manage &&
                form(
                  "limit",
                  "Guardar límite",
                  <>
                    {choose("Rol", "roleId", data.roles)}
                    <label className="grid gap-1 text-sm">
                      Operación
                      <select className={inputStyle} name="operation">
                        <option value="compra">Compra y factura</option>
                        <option value="pago">Pago</option>
                      </select>
                    </label>
                    {currency}
                    {amount}
                  </>,
                )}
              {list(data.limits)}
            </>,
          )}
          {section(
            "Proveedores",
            <>
              {finance &&
                form(
                  "supplier",
                  "Registrar proveedor",
                  <>
                    {field("Razón social", "name")}
                    {field("Identificación fiscal", "taxId")}
                    {field("País (ISO)", "country", "VE")}
                  </>,
                )}
              {list(data.suppliers)}
            </>,
          )}
        </>
      )}
    </div>
  );
}
