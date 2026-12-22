"use client";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  inspection,
  inspectionInput,
  custodyStock,
} from "@repo/contracts/agd/operations";
import { pageOf } from "@repo/contracts/common/page";
import { Button } from "@repo/ui/components/button";
import { api } from "@/lib/api/client";
import { FormError, inputStyle, statusText } from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";

export function Inspections() {
  const { active, permissions } = useWorkspace();
  const [cursor, setCursor] = useState<string>();
  const [id, setId] = useState("");
  const scope = [active?.organizationId, active?.recintoId, "inspections"];
  const allowed =
    !!active?.recintoId &&
    permissions.includes("agd.inspection.create") &&
    permissions.includes("agd.custody.read");
  const stock = useQuery({
    queryKey: [...scope, "lots", cursor],
    enabled: allowed,
    queryFn: ({ signal }) =>
      api(
        `/v1/agd/custody-stock?limit=50${cursor ? "&cursor=" + cursor : ""}`,
        { schema: pageOf(custodyStock), signal },
      ),
  });
  const lot = stock.data?.items.find((x) => x.id === id);
  const history = useQuery({
    queryKey: [...scope, id],
    enabled: allowed && !!lot,
    queryFn: ({ signal }) =>
      api(`/v1/agd/inspections?custodyId=${id}`, {
        schema: inspection.array(),
        signal,
      }),
  });
  const save = useMutation({
    mutationFn: (form: FormData) =>
      api("/v1/agd/inspections", {
        schema: inspection,
        method: "POST",
        body: inspectionInput.parse({
          custodyId: id,
          result: form.get("result"),
          notes: form.get("notes"),
        }),
      }),
    onSuccess: async () => {
      await history.refetch();
    },
  });
  if (!allowed) return null;
  function next(cursor?: string) {
    setCursor(cursor);
    setId("");
    save.reset();
  }
  return (
    <section className="space-y-4 rounded-xl border p-5">
      <h2 className="text-xl font-semibold">Inspección de mercancía</h2>
      <p className="text-sm text-slate-600">
        El acta queda vinculada al lote y al inspector. Para escalar un
        hallazgo, registra también el incidente. La inspección conserva los
        saldos y el estado del inventario.
      </p>
      <label className="grid gap-2 text-sm">
        Lote y saldo en custodia
        <select
          className={inputStyle + " min-w-0 max-w-full"}
          disabled={save.isPending}
          value={id}
          onChange={(e) => {
            setId(e.target.value);
            save.reset();
          }}
        >
          <option value="">
            {stock.isPending
              ? "Consultando lotes…"
              : stock.data?.items.length
                ? "Selecciona un lote"
                : "Sin lotes en esta página"}
          </option>
          {stock.data?.items.map((x) => (
            <option key={x.id} value={x.id}>
              {x.lot} · {x.goods} · {x.balance} {x.uom}
            </option>
          ))}
        </select>
      </label>
      {cursor && (
        <Button
          disabled={save.isPending}
          variant="outline"
          onClick={() => next()}
        >
          Volver al inicio
        </Button>
      )}
      {stock.data?.nextCursor && (
        <Button
          disabled={save.isPending}
          variant="outline"
          onClick={() => next(stock.data?.nextCursor ?? undefined)}
        >
          Más lotes
        </Button>
      )}
      {stock.error && <FormError error={statusText(stock.error)} />}
      {lot && (
        <div className="grid gap-5 md:grid-cols-2">
          {Number(lot.balance) > 0 ? (
            <form
              key={id}
              className="grid content-start gap-3 text-sm"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                save.mutate(new FormData(form), {
                  onSuccess: () => form.reset(),
                });
              }}
            >
              <label>
                Resultado
                <select
                  required
                  className={inputStyle}
                  name="result"
                  defaultValue=""
                >
                  <option value="" disabled>
                    Selecciona un resultado
                  </option>
                  <option value="conforme">Conforme</option>
                  <option value="hallazgo">Con hallazgo</option>
                </select>
              </label>
              <label>
                Observaciones
                <textarea
                  name="notes"
                  className={inputStyle}
                  required
                  minLength={5}
                  maxLength={1000}
                  rows={3}
                />
              </label>
              <Button disabled={save.isPending}>Registrar inspección</Button>
              {save.isSuccess && <p role="status">Inspección registrada.</p>}
              {save.error && <FormError error={statusText(save.error)} />}
            </form>
          ) : (
            <p>
              El lote ya no tiene saldo. Solo puedes consultar su historial.
            </p>
          )}
          <div>
            <h3 className="font-medium">Últimas 50 inspecciones</h3>
            {history.error && <FormError error={statusText(history.error)} />}
            {history.isPending && <p>Consultando historial…</p>}
            {history.data?.length === 0 && (
              <p className="text-sm">Sin inspecciones registradas.</p>
            )}
            <ul className="max-h-72 divide-y overflow-auto">
              {history.data?.map((x) => (
                <li key={x.id} className="py-3 text-sm wrap-anywhere">
                  <strong className="capitalize">{x.result}</strong> ·{" "}
                  {new Date(x.createdAt).toLocaleString("es-VE")}
                  <p>{x.notes}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
