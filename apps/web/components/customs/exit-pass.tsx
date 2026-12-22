"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { detail } from "@repo/contracts/customs/operations";
import { Button } from "@repo/ui/components/button";
import {
  QueryFeedback,
  usePurchasingScope,
} from "@/components/market/purchase-ui";
import { ModuleTitle } from "@/components/shell/module-title";
import { api } from "@/lib/api/client";
import { moment } from "./format";

const plain = (value: string) => Number(value).toLocaleString("es-VE");
export function ExitPassPrint({
  caseId,
  passId,
}: {
  caseId: string;
  passId: string;
}) {
  const { scope } = usePurchasingScope();
  const query = useQuery({
    queryKey: [...scope, "exit-pass", caseId],
    queryFn: ({ signal }) =>
      api(`/v1/customs/cases/${caseId}/operations`, { schema: detail, signal }),
  });
  const declaration = query.data?.declarations.find(
    (d) => d.exitPass?.id === passId,
  );
  const item = declaration?.exitPass;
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
          <ModuleTitle className="mt-2">Pase de salida</ModuleTitle>
        </div>
        <Button disabled={!item?.valid} onClick={() => window.print()}>
          Imprimir pase
        </Button>
      </div>
      <QueryFeedback
        pending={query.isPending}
        error={query.error}
        empty={query.isSuccess && !item}
      >
        No se encontró este pase en el expediente.
      </QueryFeedback>
      {declaration && item && (
        <article className="grid gap-5 rounded-xl border bg-white p-6 text-black print:border-0 print:p-0 print:shadow-none">
          <div className="grid gap-1 border-b pb-4">
            <h2 className="text-xl font-semibold">
              Pase de salida {item.number}
            </h2>
            <p className="text-sm">
              Control interno, sin validez oficial · Emitido el{" "}
              {moment(item.issuedAt)}
            </p>
            {!item.valid && (
              <p role="alert" className="font-semibold text-red-800">
                Sin vigencia. No ampara la salida de mercancía.
              </p>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            {[
              ["DUA", declaration.registry],
              ["Conocimiento de embarque", declaration.number],
              ["Aduana", declaration.office],
              ["Cantidad amparada", plain(item.quantity) + " " + item.uom],
              ["Cantidad entregada", plain(item.used) + " " + item.uom],
              ["Pase oficial", item.official ?? "Sin anotar"],
              ...(item.validation
                ? [["Validación de exportación", item.validation]]
                : []),
            ].map(([term, text]) => (
              <div key={term}>
                <dt className="text-neutral-600">{term}</dt>
                <dd className="font-medium break-words">{text}</dd>
              </div>
            ))}
          </dl>
          {!!declaration.bulletins.length && (
            <table className="w-full text-sm">
              <caption className="pb-2 text-left font-semibold">
                Boletines de la DUA
              </caption>
              <thead className="text-left text-neutral-600">
                <tr>
                  <th className="py-1 font-medium">Boletín</th>
                  <th className="py-1 font-medium">Banco receptor</th>
                  <th className="py-1 font-medium">Código de seguridad</th>
                </tr>
              </thead>
              <tbody>
                {declaration.bulletins.map((b) => {
                  const paid =
                    b.payment?.status === "confirmado" ? b.payment : null;
                  return (
                    <tr key={b.id} className="border-t">
                      <td className="py-2 pr-3">{b.number}</td>
                      <td className="py-2 pr-3">
                        {paid?.bank ?? "Pago pendiente"}
                      </td>
                      <td className="py-2">{paid?.securityCode ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </article>
      )}
    </section>
  );
}
