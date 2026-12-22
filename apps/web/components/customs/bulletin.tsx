"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { detail } from "@repo/contracts/customs/operations";
import { fineLetters } from "@repo/contracts/customs/recognition";
import { Button } from "@repo/ui/components/button";
import {
  QueryFeedback,
  usePurchasingScope,
} from "@/components/market/purchase-ui";
import { ModuleTitle } from "@/components/shell/module-title";
import { api } from "@/lib/api/client";
import { amount as cents, day, moment } from "./format";
import { paymentStates } from "./payments";

const names: Record<string, string> = {
  arancel: "Impuesto de importación",
  iva: "Impuesto al valor agregado",
  tasa: "Tasa por servicios de aduana",
};
function conceptName(concept: string) {
  const letter = concept.replace("multa ", "") as keyof typeof fineLetters;
  return (
    names[concept] ??
    "Multa art. 120, literal " + letter + " · " + fineLetters[letter]
  );
}
const forms = [
  ["00086", "Forma 00086 · Impuestos y multas"],
  ["87", "Forma 87 · Tasa aduanera"],
] as const;

export function BulletinPrint({
  caseId,
  bulletinId,
}: {
  caseId: string;
  bulletinId: string;
}) {
  const { scope } = usePurchasingScope();
  const query = useQuery({
    queryKey: [...scope, "bulletin", caseId],
    queryFn: ({ signal }) =>
      api(`/v1/customs/cases/${caseId}/operations`, {
        schema: detail,
        signal,
      }),
  });
  const declaration = query.data?.declarations.find((d) =>
    d.bulletins.some((b) => b.id === bulletinId),
  );
  const item = declaration?.bulletins.find((b) => b.id === bulletinId);
  return (
    <section className="grid gap-4">
      <div
        data-print-controls
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <div>
          <Link
            href="/app/aduanas"
            className="text-sm underline underline-offset-4"
          >
            Volver a Aduana
          </Link>
          <ModuleTitle className="mt-2">Boletín de liquidación</ModuleTitle>
        </div>
        <Button disabled={!item} onClick={() => window.print()}>
          Imprimir boletín
        </Button>
      </div>
      <QueryFeedback
        pending={query.isPending}
        error={query.error}
        empty={query.isSuccess && !item}
      >
        No se encontró este boletín en el expediente.
      </QueryFeedback>
      {declaration && item && (
        <article className="grid gap-5 rounded-xl border bg-white p-6 text-black print:border-0 print:p-0 print:shadow-none">
          <div className="grid gap-1 border-b pb-4">
            <h2 className="text-xl font-semibold">
              Boletín {item.kind === "complementario" && "complementario "}
              {item.number}
            </h2>
            <p className="text-sm">
              Control interno, sin validez oficial · Emitido el{" "}
              {moment(item.issuedAt)}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            {[
              ["DUA", declaration.registry],
              ["Conocimiento de embarque", declaration.number],
              ["Aduana", declaration.office],
              ["Factura", declaration.invoice],
              [
                "Referencia de selectividad",
                declaration.selectivity?.reference,
              ],
              [
                "Acta de reconocimiento",
                declaration.act?.number ?? "No aplica",
              ],
            ].map(([term, text]) => (
              <div key={term}>
                <dt className="text-neutral-600">{term}</dt>
                <dd className="font-medium break-words">{text}</dd>
              </div>
            ))}
          </dl>
          {forms.map(([form, title]) => {
            const lines = item.lines.filter((line) => line.form === form);
            if (!lines.length) return null;
            return (
              <table key={form} className="w-full text-sm">
                <caption className="pb-2 text-left font-semibold">
                  {title}
                </caption>
                <tbody>
                  {lines.map((line, i) => (
                    <tr key={i} className="border-t">
                      <td className="py-2 pr-4">{conceptName(line.concept)}</td>
                      <td className="py-2 text-right whitespace-nowrap tabular-nums">
                        {cents(line.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          })}
          <p className="flex justify-between gap-4 border-t-2 border-black pt-3 text-lg font-semibold tabular-nums">
            <span>Total a pagar</span>
            <span>
              {cents(item.total)} {item.currency}
            </span>
          </p>
          <section className="grid gap-1 rounded-md border border-black p-4 text-sm">
            <h3 className="font-semibold">
              Banco receptor ·{" "}
              {item.payment ? paymentStates[item.payment.status] : "Sin pagar"}
            </h3>
            {item.payment && item.payment.status !== "rechazado" && (
              <>
                <p>
                  {item.payment.bank} · Operación {item.payment.operation} ·{" "}
                  {day(item.payment.paidOn)}
                </p>
                <p className="text-base font-semibold">
                  Código de seguridad {item.payment.securityCode}
                </p>
              </>
            )}
          </section>
        </article>
      )}
    </section>
  );
}
