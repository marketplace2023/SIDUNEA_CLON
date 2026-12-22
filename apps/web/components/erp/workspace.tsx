"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type z } from "zod";
import {
  extras,
  workspace,
  row,
  saved,
  inputs,
  movement,
  type Action,
} from "@repo/contracts/erp/records";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  inputStyle,
  FormError,
  statusText,
} from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";
type Row = z.output<typeof row>;
type Option = { id: string; title: string };
export const routes: Record<Action, string> = {
  withhold: "fiscal/withholdings",
  book: "fiscal/books",
  seal: "fiscal/books/:id/close",
  file: "fiscal/returns",
  certificate: "agd/certificates",
  issueCertificate: "agd/certificates/:id/issue",
  pledge: "agd/pledges",
  activate: "agd/pledges/:id/activate",
  release: "agd/pledges/:id/release",
  rating: "market/seller-orders/:id/reviews",
  dispute: "market/seller-orders/:id/disputes",
  resolve: "market/disputes/:id/resolve",
  moderate: "market/reviews/:id/moderate",
  period: "erp/periods",
  account: "erp/accounts",
  center: "erp/cost-centers",
  rule: "erp/posting-rules",
  bank: "erp/bank-accounts",
  rate: "market/commission-rules",
  execute: "market/seller-orders/:id/executions",
  accept: "market/executions/:id/accept",
  charges: "erp/invoices/from-charges",
  executions: "erp/invoices/from-executions",
  issue: "erp/invoices/:id/issue",
  credit: "erp/invoices/:id/credit-notes",
  debit: "erp/invoices/:id/debit-notes",
  payment: "erp/payment-evidence",
  review: "erp/payments/:id/review",
  statement: "erp/bank-statements",
  reconcile: "erp/reconciliations",
  post: "erp/journal-entries/:id/post",
  reverse: "erp/journal-entries/:id/reverse",
  close: "erp/periods/:id/close",
  settle: "market/settlements",
  confirm: "market/settlements/:id/review",
};
const panel = "grid min-w-0 content-start gap-3 rounded-xl border bg-card p-4";
const fmt = (n: string) => {
  const [whole, frac] = n.split(".");
  return BigInt(whole!).toLocaleString("es-VE") + (frac ? "," + frac : "");
};
function Select({
  label,
  name,
  options,
  optional = false,
  initial = "",
}: {
  label: string;
  name: string;
  options: Option[];
  optional?: boolean;
  initial?: string;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      {label}
      <select
        className={inputStyle}
        name={name}
        defaultValue={initial}
        required={!optional}
      >
        <option value="">{optional ? "Sin asignar" : "Seleccionar"}</option>
        {options.map((o) => (
          <option value={o.id} key={o.id}>
            {o.title}
          </option>
        ))}
      </select>
    </label>
  );
}
function List({
  title,
  items,
  actions,
}: {
  title: string;
  items: Row[];
  actions?: (x: Row) => ReactNode;
}) {
  return (
    <section className={panel}>
      <h3 className="font-semibold">
        {title} · {items.length}
      </h3>
      {!items.length && (
        <p className="text-sm text-muted-foreground">Sin registros.</p>
      )}
      {items.map((x) => (
        <article
          key={x.id + x.status + x.currency}
          className="grid min-w-0 gap-2 border-t pt-3 text-sm wrap-anywhere"
        >
          <div className="flex flex-wrap justify-between gap-2">
            <strong>{x.title}</strong>
            {x.amount && (
              <strong className="tabular-nums">
                {fmt(x.amount)} {x.currency}
              </strong>
            )}
          </div>
          {x.detail && <p className="text-muted-foreground">{x.detail}</p>}
          <div className="flex flex-wrap items-center gap-3">
            {x.status && (
              <span className="rounded bg-muted px-2 py-1">
                {x.status.replaceAll("_", " ")}
              </span>
            )}
            {x.balance && x.kind !== "nota_credito" && (
              <span>
                Saldo {fmt(x.balance)} {x.currency}
              </span>
            )}
            {x.doc && (
              <Link href={`/app/documentos/${x.doc}`} className="underline">
                Ver documento
              </Link>
            )}
          </div>
          {actions?.(x)}
        </article>
      ))}
    </section>
  );
}
const options = (codes: string[]) =>
  codes.map((id) => ({ id, title: id.replaceAll("_", " ") }));
const date = (label: string, name: string) => (
  <Field required label={label} name={name} type="date" />
);
const dates = (
  <>
    {date("Desde", "from")}
    {date("Hasta", "until")}
  </>
);
const money = (
  <Field
    label="Importe"
    name="amount"
    required
    type="number"
    step="0.01"
    min="0.01"
  />
);
const reason = <Field label="Motivo" name="reason" minLength={5} required />;
const currency = (
  <Field label="Moneda" name="currency" pattern="[A-Z]{3}" required />
);
const codeName = (
  <>
    <Field label="Código contable" name="code" required />
    <Field label="Denominación" name="name" required />
  </>
);
type Mode =
  "titulos" | "moderacion" | "compras" | "ventas" | "finanzas" | "contabilidad";
export function ErpWorkspace({ mode }: { mode: Mode }) {
  const { scope, profile } = usePurchasingScope();
  const can = (p: string) => profile.permissions.includes(p);
  const ledger = can("erp.ledger.read"),
    finance = can("erp.invoice.create"),
    buyer = mode === "compras",
    seller = mode === "ventas";
  const special = mode === "titulos" || mode === "moderacion";
  const enabled = special
    ? mode === "titulos"
      ? can("agd.title.read")
      : can("market.dispute.manage")
    : can("market.order.read") &&
      !profile.active?.recintoId &&
      (ledger || buyer || seller);
  const tabs = special
    ? [mode === "titulos" ? "Títulos" : "Reseñas y disputas"]
    : [
        ...(buyer || seller ? ["Servicios"] : []),
        ...(buyer || (finance && !seller) ? ["Facturas", "Cobros"] : []),
        ...(ledger && !buyer && !seller
          ? ["Contabilidad", "Conciliación", "Configuración"]
          : []),
        ...(seller || (ledger && !buyer) ? ["Liquidaciones"] : []),
      ];
  if (!special && (buyer || seller)) tabs.push("Reseñas y disputas");
  if (!special && ledger && !buyer && !seller && can("fiscal.book.close"))
    tabs.push("Libros fiscales");
  const [tab, setTab] = useState("");
  const current = tabs.includes(tab)
    ? tab
    : mode === "contabilidad"
      ? "Contabilidad"
      : tabs[0];
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...scope, "erp", mode],
    staleTime: 0,
    enabled,
    queryFn: async ({ signal }) => {
      if (!special)
        return api("/v1/erp/workspace", { schema: workspace, signal });
      const extra = await api(
        mode === "titulos"
          ? "/v1/agd/title-workspace"
          : "/v1/market/finance-moderation",
        { schema: extras, signal },
      );
      return workspace.parse({
        extra,
        documents: extra.documents,
        lots: [],
        invoices: [],
        payments: [],
        accounts: [],
        centers: [],
        rules: [],
        periods: [],
        entries: [],
        trial: [],
        banks: [],
        statements: [],
        commissions: [],
        settlements: [],
        orders: [],
        executions: [],
        rates: [],
      });
    },
  });
  const [error, setError] = useState("");
  const [csv, setCsv] = useState<z.output<typeof movement>[]>([]);
  const action = useMutation({
    mutationFn: ({
      path,
      body,
    }: {
      path: string;
      body: object;
      form: HTMLFormElement;
    }) => api(`/v1/${path}`, { schema: saved, method: "POST", body }),
    onSuccess: (_, c) => {
      c.form.reset();
      delete c.form.dataset.request;
      if (c.path === routes.statement) setCsv([]);
    },
    onSettled: () => client.invalidateQueries({ queryKey: scope }),
  });
  if (!enabled) return null;
  const data = query.data;
  if (!data)
    return query.error ? (
      <FormError error={statusText(query.error)} />
    ) : (
      <p>Cargando información administrativa…</p>
    );
  function form(
    k: Action,
    label: string,
    children?: ReactNode,
    id = "",
    extra: object = {},
  ) {
    return (
      <form
        className="grid min-w-0 content-start gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget;
          const fields = new FormData(f);
          const body: Record<string, unknown> = {
            ...Object.fromEntries(
              [...fields.entries()].filter(([, v]) => v !== ""),
            ),
            ...extra,
          };
          if (k === "rating") body.rating = Number(body.rating);
          if (k === "payment") {
            f.dataset.request ??= crypto.randomUUID();
            body.requestId = f.dataset.request;
          }
          if (k === "statement") body.lines = csv;
          if (k === "charges" || k === "executions")
            body.ids = fields.getAll("ids");
          const parsed = inputs[k].safeParse(body);
          setError("");
          action.reset();
          if (!parsed.success) {
            setError(
              "Revisa los campos, las fechas y los importes seleccionados.",
            );
            return;
          }
          action.mutate({
            path: routes[k].replace(":id", id),
            body: parsed.data,
            form: f,
          });
        }}
      >
        {children && (
          <div className="grid min-w-0 items-end gap-3 sm:grid-cols-2">
            {children}
          </div>
        )}
        <Button disabled={action.isPending} className="justify-self-start">
          {label}
        </Button>
      </form>
    );
  }
  const docs = (types: string[] = [], optional = false) => (
    <Select
      name="versionId"
      label={optional ? "Factura fiscal adjunta" : "Documento aprobado"}
      options={data.documents.filter(
        (d) => !types.length || types.includes(d.kind ?? ""),
      )}
      optional={optional}
    />
  );
  const review = (k: "review" | "accept", x: Row) => (
    <div className="flex flex-wrap gap-3">
      {form(
        k,
        k === "review" ? "Aprobar y aplicar" : "Aceptar ejecución",
        null,
        x.id,
        { approve: true },
      )}
      <details>
        <summary className="cursor-pointer py-2">Observar o rechazar</summary>
        {form(k, "Confirmar con motivo", reason, x.id, { approve: false })}
      </details>
    </div>
  );
  const invoices = data.invoices.filter((i) => (buyer ? !i.mine : i.mine));
  const sources = new Map<string, Row[]>();
  for (const x of data.lots) {
    const k = x.kind + "-" + x.parent;
    sources.set(k, [...(sources.get(k) ?? []), x]);
  }
  const payments = data.payments.filter((p) => (buyer ? !p.mine : p.mine));
  return (
    <section className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">
          {special
            ? current
            : buyer
              ? "Documentos del comprador"
              : seller
                ? "Ejecuciones y comisiones"
                : "Gestión administrativa"}
        </h2>
        <Button variant="outline" onClick={() => query.refetch()}>
          Actualizar registros
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Button
            key={t}
            variant={current === t ? "default" : "outline"}
            onClick={() => {
              setTab(t);
              action.reset();
              setError("");
            }}
          >
            {t}
          </Button>
        ))}
      </div>
      {error || action.error ? (
        <FormError error={error || statusText(action.error)} />
      ) : (
        action.data && (
          <p role="status" className="rounded-lg bg-muted p-3 text-sm">
            Registro guardado · {action.data.status}
          </p>
        )
      )}
      {current === "Títulos" && (
        <>
          <p className="text-sm">
            El borrador carece de validez jurídica. Jurídico debe verificar un
            dictamen vigente antes de registrar la emisión.
          </p>
          {can("agd.title.prepare") && (
            <div className={panel}>
              {form(
                "certificate",
                "Preparar certificado",
                <>
                  <Select
                    name="custodyId"
                    label="Custodia"
                    options={data.extra.custodys}
                  />
                  <Field
                    name="quantity"
                    label="Cantidad por certificar"
                    type="number"
                    min="0.0001"
                    step="0.0001"
                    required
                  />
                  {date("Vigente hasta", "until")}
                </>,
              )}
            </div>
          )}
          <List
            title="Certificados de depósito"
            items={data.extra.certificates}
            actions={(x) => (
              <>
                {x.status === "borrador" &&
                  can("agd.title.approve") &&
                  form(
                    "issueCertificate",
                    "Registrar emisión con dictamen",
                    docs(["AGD-AGD-DOC-JUR-001"]),
                    x.id,
                  )}
                {x.status === "emitido" &&
                  can("agd.title.prepare") &&
                  form(
                    "pledge",
                    "Preparar prenda",
                    <>
                      <Select
                        name="creditorId"
                        label="Acreedor"
                        options={data.extra.creditors}
                      />
                      <Field
                        name="quantity"
                        label="Cantidad garantizada"
                        min="0.0001"
                        step="0.0001"
                        type="number"
                        required
                      />
                      {money}
                      {currency}
                      {date("Vencimiento", "due")}
                    </>,
                    x.id,
                    { certificateId: x.id },
                  )}
              </>
            )}
          />
          <List
            title="Garantías"
            items={data.extra.pledges}
            actions={(x) =>
              can("agd.title.approve") &&
              x.status !== "liberada" &&
              form(
                x.status === "borrador" ? "activate" : "release",
                x.status === "borrador"
                  ? "Activar con respaldo"
                  : "Liberar con constancia del acreedor",
                docs(["AGD-AGD-DOC-INF-011"]),
                x.id,
              )
            }
          />
        </>
      )}
      {current === "Libros fiscales" && (
        <>
          <div className={panel}>
            {form(
              "book",
              "Generar libro",
              <>
                <Select
                  name="kind"
                  label="Tipo de libro"
                  options={options(["compras", "ventas"])}
                />
                {dates}
              </>,
            )}
          </div>
          <List
            title="Libros"
            items={data.extra.books}
            actions={(x) => (
              <>
                <details>
                  <summary className="cursor-pointer">Ver líneas</summary>
                  <List
                    title="Documentos"
                    items={data.extra.entriesFiscal.filter(
                      (l) => l.parent === x.id,
                    )}
                  />
                </details>
                {x.status === "abierto" &&
                  form(
                    "seal",
                    "Cerrar libro",
                    <Field
                      name="reason"
                      label="Justificación si hay diferencias"
                      minLength={5}
                    />,
                    x.id,
                  )}
              </>
            )}
          />
          <div className={panel}>
            {form(
              "withhold",
              "Registrar retención",
              <>
                <Select
                  name="invoiceId"
                  label="Factura de origen"
                  options={data.invoices.filter(
                    (x) =>
                      x.kind !== "nota_credito" &&
                      x.status !== "anulada" &&
                      x.status !== "borrador",
                  )}
                />
                <Select
                  label="Tributo"
                  name="concept"
                  options={options(["iva", "islr"])}
                />
                <Field label="Número de retención" name="number" required />
                <Field
                  label="Base retenida"
                  name="base"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                />
                <Field
                  label="Tasa en fracción de uno"
                  name="rate"
                  type="number"
                  min="0"
                  max="1"
                  step="0.000001"
                  required
                />
                {date("Fecha de retención", "date")}
                {docs([
                  "AGD-SEN-DOC-INF-009",
                  "AGD-SEN-DOC-INF-010",
                  "AGD-ERP-DOC-INF-008",
                ])}
              </>,
            )}
          </div>
          <List title="Retenciones" items={data.extra.withholdings} />
          <div className={panel}>
            {form(
              "file",
              "Registrar declaración externa",
              <>
                <Select
                  name="bookId"
                  label="Libro cerrado"
                  options={data.extra.books.filter(
                    (x) => x.status === "cerrado",
                  )}
                />
                <Select
                  name="obligationId"
                  label="Obligación fiscal"
                  options={data.extra.obligations}
                />
                <Field
                  label="Total presentado"
                  name="total"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                />
                {date("Presentada el", "date")}
                {docs([
                  "AGD-SEN-DOC-INF-013",
                  "AGD-SEN-DOC-INF-014",
                  "AGD-SID-DOC-INF-012",
                ])}
              </>,
            )}
          </div>
          <List
            title="Declaraciones y diferencias"
            items={data.extra.returns}
          />
        </>
      )}
      {current === "Reseñas y disputas" && (
        <>
          {!special && (
            <List
              title="Subpedidos"
              items={data.extra.sellers.filter((x) =>
                buyer ? !x.mine : x.mine,
              )}
              actions={(x) => (
                <>
                  {buyer &&
                    can("market.review.create") &&
                    x.status === "cumplido" &&
                    form(
                      "rating",
                      "Enviar reseña",
                      <>
                        <Field
                          name="rating"
                          label="Valoración del 1 al 5"
                          min="1"
                          max="5"
                          type="number"
                          required
                        />
                        <Field name="comment" label="Comentario" required />
                      </>,
                      x.id,
                    )}
                  {can("market.order.cancel") && (
                    <details>
                      <summary className="cursor-pointer">
                        Abrir disputa
                      </summary>
                      {form(
                        "dispute",
                        "Registrar disputa",
                        <>
                          {reason}
                          {money}
                        </>,
                        x.id,
                      )}
                    </details>
                  )}
                </>
              )}
            />
          )}
          <List
            title="Reseñas"
            items={data.extra.reviews}
            actions={(x) =>
              special &&
              x.status === "pendiente" && (
                <>
                  {form("moderate", "Publicar reseña", null, x.id, {
                    approve: true,
                  })}
                  {form("moderate", "Rechazar reseña", reason, x.id, {
                    approve: false,
                  })}
                </>
              )
            }
          />
          <List
            title="Disputas"
            items={data.extra.disputes}
            actions={(x) =>
              special &&
              x.status === "abierta" &&
              form(
                "resolve",
                "Cerrar disputa",
                <Field
                  name="reason"
                  label="Resolución"
                  minLength={5}
                  required
                />,
                x.id,
              )
            }
          />
        </>
      )}
      {current === "Servicios" && (
        <>
          {seller && can("market.execution.register") && (
            <List
              title="Servicios por registrar"
              items={data.orders}
              actions={(x) =>
                form(
                  "execute",
                  "Registrar ejecución",
                  <>
                    <Field
                      name="quantity"
                      label="Cantidad ejecutada"
                      required
                      type="number"
                      min="0.0001"
                      step="0.0001"
                      defaultValue={x.amount ?? ""}
                    />
                    {date("Fecha del servicio", "date")}
                    {docs(["AGD-LEV-MKT-010", "AGD-ERP-DOC-INF-005"])}
                  </>,
                  x.parent!,
                  { itemId: x.id },
                )
              }
            />
          )}
          <List
            title="Ejecuciones de servicio"
            items={data.executions.filter((x) => (buyer ? !x.mine : x.mine))}
            actions={(x) =>
              buyer &&
              can("market.execution.accept") &&
              x.status === "registrada" &&
              review("accept", x)
            }
          />
        </>
      )}
      {current === "Facturas" && (
        <>
          <p className="text-sm text-muted-foreground">
            La factura administrativa registra los servicios ejecutados. La
            factura fiscal se adjunta por separado.
          </p>
          {!buyer &&
            finance &&
            Array.from(sources, ([key, items]) => (
              <div className={panel} key={key}>
                <h3 className="font-semibold">
                  {items[0]?.kind === "charge"
                    ? "Cargos aprobados"
                    : "Ejecuciones aceptadas"}
                </h3>
                {form(
                  items[0]?.kind === "charge" ? "charges" : "executions",
                  "Crear borrador",
                  <>
                    {items.map((i) => (
                      <label
                        key={i.id}
                        className="flex items-center gap-2 text-sm"
                      >
                        <input type="checkbox" name="ids" value={i.id} />
                        {i.title} · {fmt(i.amount!)} {i.currency}
                      </label>
                    ))}
                  </>,
                )}
              </div>
            ))}
          <List
            title={buyer ? "Facturas y notas recibidas" : "Facturas y notas"}
            items={invoices}
            actions={(x) => (
              <>
                {!buyer &&
                  can("erp.invoice.issue") &&
                  x.status === "borrador" &&
                  form(
                    "issue",
                    "Emitir factura",
                    <>
                      {date("Vencimiento", "due")}
                      {docs(
                        ["AGD-SEN-DOC-INF-006", "AGD-ERP-DOC-INF-006"],
                        true,
                      )}
                    </>,
                    x.id,
                  )}
                {!buyer &&
                  can("erp.invoice.issue") &&
                  x.kind === "factura" &&
                  ["emitida", "parcial", "pagada"].includes(x.status!) && (
                    <details>
                      <summary className="cursor-pointer">
                        Ajustar con una nota
                      </summary>
                      <div className="grid gap-4 py-3">
                        {x.status !== "pagada" &&
                          form(
                            "credit",
                            "Emitir nota de crédito",
                            <>
                              {money}
                              {reason}
                            </>,
                            x.id,
                          )}
                        {form(
                          "debit",
                          "Emitir nota de débito",
                          <>
                            {money}
                            {reason}
                          </>,
                          x.id,
                        )}
                      </div>
                    </details>
                  )}
                {can("payments.evidence.create") &&
                  x.kind !== "nota_credito" &&
                  ["emitida", "parcial"].includes(x.status!) && (
                    <details>
                      <summary className="cursor-pointer">
                        Registrar pago externo
                      </summary>
                      {form(
                        "payment",
                        "Enviar comprobante",
                        <>
                          <Field name="bank" label="Banco emisor" required />
                          <Field
                            name="reference"
                            label="Referencia bancaria"
                            required
                          />
                          {money}
                          {date("Fecha del pago", "date")}
                          {docs([
                            "AGD-LEV-MKT-011",
                            "AGD-ERP-DOC-INF-008",
                            "AGD-SEN-DOC-INF-008",
                          ])}
                        </>,
                        x.id,
                        { currency: x.currency, invoiceId: x.id },
                      )}
                    </details>
                  )}
              </>
            )}
          />
        </>
      )}
      {current === "Cobros" && (
        <List
          title="Comprobantes"
          items={payments}
          actions={(x) =>
            !buyer &&
            can("payments.payment.review") &&
            x.status === "en_verificacion" &&
            review("review", x)
          }
        />
      )}
      {current === "Contabilidad" && (
        <>
          <List
            title="Períodos contables"
            items={data.periods}
            actions={(x) =>
              can("erp.period.close") &&
              x.status === "abierto" && (
                <details>
                  <summary className="cursor-pointer">
                    Cierre definitivo
                  </summary>
                  {form("close", "Comprobar pendientes y cerrar", null, x.id)}
                </details>
              )
            }
          />
          <List title="Balance de comprobación por moneda" items={data.trial} />
          <List
            title="Libro diario"
            items={data.entries}
            actions={(x) =>
              can("erp.entry.post") &&
              (x.status === "borrador"
                ? form("post", "Aplicar regla contable", null, x.id)
                : x.status === "contabilizado" &&
                  x.kind !== "reversion" && (
                    <details>
                      <summary className="cursor-pointer">
                        Revertir asiento
                      </summary>
                      {form("reverse", "Crear contrasiento", reason, x.id)}
                    </details>
                  ))
            }
          />
        </>
      )}

      {current === "Configuración" && (
        <>
          {can("erp.account.manage") && (
            <div className="grid min-w-0 gap-4 lg:grid-cols-2">
              <div className={panel}>
                {form("period", "Abrir período", dates)}
              </div>
              <div className={panel}>
                {form(
                  "account",
                  "Crear cuenta",
                  <>
                    {codeName}
                    <Select
                      name="kind"
                      label="Clase de cuenta"
                      options={options([
                        "activo",
                        "pasivo",
                        "patrimonio",
                        "ingreso",
                        "gasto",
                        "orden",
                      ])}
                    />
                  </>,
                )}
              </div>
              <div className={panel}>
                {form("center", "Crear centro de costo", codeName)}
              </div>
              <div className={panel}>
                {form(
                  "rule",
                  "Guardar regla de contabilización",
                  <>
                    <Select
                      name="event"
                      label="Hecho contable"
                      options={options([
                        "factura",
                        "nota_credito",
                        "nota_debito",
                        "cobro",
                        "comision",
                        "factura_proveedor",
                        "pago_proveedor",
                      ])}
                    />
                    <Select
                      name="debit"
                      label="Cuenta deudora"
                      options={data.accounts}
                    />
                    <Select
                      name="credit"
                      label="Cuenta acreedora"
                      options={data.accounts}
                    />
                    <Select
                      name="center"
                      label="Centro de costo"
                      options={data.centers}
                      optional
                    />
                  </>,
                )}
              </div>
              <div className={panel}>
                {form(
                  "bank",
                  "Registrar cuenta bancaria",
                  <>
                    <Field name="name" label="Entidad bancaria" required />
                    <Field
                      name="ending"
                      label="Últimos cuatro dígitos"
                      pattern="[0-9]{4}"
                      required
                    />
                    {currency}
                    <Select
                      name="account"
                      label="Cuenta del activo"
                      options={data.accounts.filter((a) => a.kind === "activo")}
                    />
                  </>,
                )}
              </div>
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <List title="Plan de cuentas" items={data.accounts} />
            <List title="Reglas contables" items={data.rules} />
            <List title="Centros de costo" items={data.centers} />
            <List title="Bancos" items={data.banks} />
          </div>
        </>
      )}
      {current === "Conciliación" && (
        <>
          {can("payments.bank.reconcile") && (
            <section className={panel}>
              <h3 className="font-semibold">Importar cobros bancarios</h3>
              <p className="text-sm">
                Selecciona un CSV con encabezado fecha;referencia;importe y una
                fila por movimiento. Usa fechas AAAA-MM-DD e importes con punto
                decimal.
              </p>
              <Field
                type="file"
                label="Vista previa de extracto CSV"
                accept=".csv"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  setCsv([]);
                  setError("");
                  if (!f) return;
                  if (f.size > 500000) {
                    setError("El extracto excede 500 KB.");
                    return;
                  }
                  const lines = (await f.text()).trim().split(/\r?\n/);
                  if (
                    lines.shift()?.trim().toLowerCase() !==
                      "fecha;referencia;importe" ||
                    !lines.length ||
                    lines.length > 500
                  ) {
                    setError(
                      "Comprueba el encabezado y el límite de 500 líneas.",
                    );
                    return;
                  }
                  const output = [];
                  for (const line of lines) {
                    const [date, reference, amount, ...rest] = line
                      .split(";")
                      .map((x) => x.trim());
                    const parsed = movement.safeParse({
                      date,
                      reference,
                      amount,
                    });
                    if (!parsed.success || rest.length) {
                      setError("Revisa la fila " + (output.length + 2));
                      return;
                    }
                    output.push(parsed.data);
                  }
                  setCsv(output);
                }}
              />
              {csv.length > 0 && (
                <>
                  <ul className="max-h-52 overflow-auto text-sm">
                    {csv.map((l, i) => (
                      <li key={i}>
                        {l.date} · {l.reference} · {fmt(l.amount)}
                      </li>
                    ))}
                  </ul>
                  {form(
                    "statement",
                    "Confirmar importación",
                    <>
                      <Select
                        name="bankId"
                        label="Cuenta bancaria"
                        options={data.banks}
                      />
                      {docs()}
                    </>,
                  )}
                </>
              )}
            </section>
          )}
          <List
            title="Movimientos bancarios"
            items={data.statements}
            actions={(x) => {
              const candidates = payments.filter(
                (p) =>
                  !p.parent &&
                  p.status === "aprobado" &&
                  p.currency === x.currency,
              );
              const match = candidates.find(
                (p) =>
                  p.amount === x.amount &&
                  p.title
                    .toLowerCase()
                    .startsWith(x.title.toLowerCase() + " · "),
              );
              return (
                x.status === "pendiente" &&
                can("payments.bank.reconcile") &&
                form(
                  "reconcile",
                  "Confirmar conciliación",
                  <>
                    <Select
                      name="paymentId"
                      label="Pago aprobado"
                      initial={match?.id}
                      options={candidates.map((p) => ({
                        id: p.id,
                        title: p.title + " · " + fmt(p.amount!),
                      }))}
                    />
                    <Field
                      name="reason"
                      label="Motivo si hay diferencia"
                      minLength={5}
                    />
                  </>,
                  x.id,
                  { lineId: x.id },
                )
              );
            }}
          />
        </>
      )}
      {current === "Liquidaciones" && (
        <>
          {can("market.settlement.review") && (
            <div className={panel}>
              {form(
                "rate",
                "Registrar comisión vigente",
                <>
                  {dates}
                  <Field
                    label="Tasa en fracción de uno"
                    name="rate"
                    type="number"
                    min="0"
                    max="1"
                    step="0.000001"
                    required
                  />
                </>,
              )}
            </div>
          )}
          <List title="Tasas de comisión" items={data.rates} />
          {can("erp.invoice.issue") && (
            <div className={panel}>
              {form(
                "settle",
                "Preparar liquidación",
                <>
                  {dates}
                  {currency}
                </>,
              )}
            </div>
          )}
          <List
            title="Liquidaciones por prestador"
            items={data.settlements}
            actions={(x) =>
              x.status === "borrador" &&
              can("market.settlement.review") &&
              form("confirm", "Revisar liquidación", null, x.id)
            }
          />
          <List title="Comisiones por documento" items={data.commissions} />
        </>
      )}
    </section>
  );
}
