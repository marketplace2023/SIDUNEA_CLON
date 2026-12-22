"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { kardexMovement, kardexQuery } from "@repo/contracts/agd/reception";
import { pageOf } from "@repo/contracts/common/page";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, value } from "@/components/forms/fields";
import {
  localTime,
  Pagination,
  QueryFeedback,
  usePurchasingScope,
} from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";

const movementLabels = {
  entrada: "Entrada",
  ubicacion: "Ubicación",
  cambio_estado: "Cambio de estado",
  preparacion: "Preparación",
  salida: "Salida",
  devolucion: "Devolución",
  ajuste: "Ajuste",
  division: "División",
  union: "Unión",
};
const filters = [
  { name: "owner", label: "Depositante", maxLength: 150 },
  { name: "lot", label: "Código de lote", maxLength: 150 },
  { name: "lpn", label: "Unidad de manejo (LPN)", maxLength: 48 },
  { name: "from", label: "Desde", type: "date" },
  { name: "through", label: "Hasta", type: "date" },
] as const;
const movementPage = pageOf(kardexMovement);

export function Kardex() {
  const { scope } = usePurchasingScope();
  const [search, setSearch] = useState("");
  const [cursor, setCursor] = useState<string>();
  const [error, setError] = useState("");
  const list = useQuery({
    queryKey: [...scope, "warehouse-kardex", search, cursor],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams(search);
      params.set("limit", "25");
      if (cursor) params.set("cursor", cursor);
      return api(`/v1/wms/kardex?${params}`, { schema: movementPage, signal });
    },
  });

  return (
    <section className="grid min-w-0 gap-4 rounded-xl border bg-card p-4">
      <form
        role="search"
        aria-label="Filtrar movimientos"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const params = new URLSearchParams();
          for (const { name } of filters) {
            const input = value(data, name).trim();
            if (input) params.set(name, input);
          }
          const valid = kardexQuery.safeParse(Object.fromEntries(params));
          if (!valid.success) {
            setError(valid.error.issues[0]?.message ?? "Revisa los filtros.");
            return;
          }
          setError("");
          setCursor(undefined);
          setSearch(params.toString());
        }}
      >
        {filters.map((field) => (
          <Field key={field.name} {...field} autoComplete="off" />
        ))}
        <div className="flex flex-wrap items-end gap-2">
          <Button type="submit">Buscar movimientos</Button>
          <Button
            type="reset"
            variant="outline"
            onClick={() => {
              setError("");
              setCursor(undefined);
              setSearch("");
            }}
          >
            Limpiar
          </Button>
        </div>
      </form>
      <FormError error={error} />
      <QueryFeedback
        pending={list.isPending}
        error={list.error}
        empty={list.data?.items.length === 0}
      >
        No hay movimientos para estos filtros.
      </QueryFeedback>
      {(list.data?.items.length ?? 0) > 0 && (
        <div
          className="overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label="Movimientos de inventario"
        >
          <table className="w-full min-w-[48rem] text-left text-sm">
            <caption className="sr-only">
              Movimientos de inventario y saldo acumulado por unidad de manejo
            </caption>
            <thead>
              <tr className="border-b">
                <th scope="col" className="p-2">
                  Fecha y movimiento
                </th>
                <th scope="col" className="p-2">
                  Depositante y lote
                </th>
                <th scope="col" className="p-2">
                  Unidad y ubicación
                </th>
                <th scope="col" className="p-2 text-right">
                  Variación
                </th>
                <th scope="col" className="p-2 text-right">
                  Saldo de la unidad
                </th>
              </tr>
            </thead>
            <tbody>
              {list.data?.items.map((row) => (
                <tr key={row.id} className="border-b align-top">
                  <td className="p-2">
                    <span className="block font-medium">
                      {movementLabels[row.kind]}
                    </span>
                    <time dateTime={row.performedAt}>
                      {localTime(row.performedAt)}
                    </time>
                    {row.reason && <p className="break-words">{row.reason}</p>}
                  </td>
                  <td className="p-2">
                    <span className="block">{row.owner ?? row.ownerId}</span>
                    {row.lot}
                  </td>
                  <td className="p-2">
                    <span className="block break-all font-mono">{row.lpn}</span>
                    {row.warehouse}
                    {(row.fromLocation || row.toLocation) && (
                      <span className="block">
                        {row.fromLocation ?? "Sin ubicación"} →{" "}
                        {row.toLocation ?? "Sin ubicación"}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap p-2 text-right tabular-nums">
                    {row.delta} {row.uom}
                  </td>
                  <td className="whitespace-nowrap p-2 text-right tabular-nums">
                    {row.balance} {row.uom}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination
        cursor={cursor}
        next={list.data?.nextCursor}
        change={setCursor}
      />
    </section>
  );
}
