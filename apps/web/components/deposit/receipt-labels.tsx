"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import type { z } from "zod";
import JsBarcode from "jsbarcode";
import { pageOf } from "@repo/contracts/common/page";
import { handlingUnit } from "@repo/contracts/agd/reception";
import { Button } from "@repo/ui/components/button";
import {
  QueryFeedback,
  usePurchasingScope,
} from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";

type Unit = z.output<typeof handlingUnit>;

function Label({ unit }: { unit: Unit }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const code = unit.sscc ? "00" + unit.sscc : unit.lpn;
  const label = unit.sscc ? "(00) " + unit.sscc : unit.lpn;
  useEffect(() => {
    if (canvas.current)
      JsBarcode(canvas.current, code, {
        format: unit.sscc ? "CODE128C" : "CODE128",
        ean128: Boolean(unit.sscc),
        width: 2,
        height: 42,
        displayValue: false,
        margin: unit.sscc ? 20 : 8,
      });
  }, [code, unit.sscc]);
  return (
    <li className="grid min-w-0 break-inside-avoid gap-1 rounded border bg-white p-3 text-black">
      <p className="break-words text-sm font-semibold">{unit.description}</p>
      <p className="text-xs">
        {unit.lot} · {unit.quantity} {unit.uom}
        {unit.stockStatus === "cuarentena" ? " · CUARENTENA" : ""}
      </p>
      <canvas
        ref={canvas}
        aria-label={`Código de barras ${label}`}
        className="h-auto w-full"
      />
      <p className="break-all font-mono text-[11px]">{label}</p>
      {unit.sscc && (
        <p className="break-all font-mono text-[11px]">{unit.lpn}</p>
      )}
    </li>
  );
}

export function ReceiptLabels({ receiptId }: { receiptId: string }) {
  const { scope, profile } = usePurchasingScope();
  const allowed = profile.permissions.includes("wms.stock.read");
  const labels = useQuery({
    enabled: allowed,
    queryKey: [...scope, "receipt-labels", receiptId],
    queryFn: async ({ signal }) => {
      const items: Unit[] = [];
      let cursor: string | null = null;
      do {
        const page: { items: Unit[]; nextCursor: string | null } = await api(
          `/v1/wms/handling-units?receiptId=${receiptId}&limit=200${cursor ? "&cursor=" + cursor : ""}`,
          { schema: pageOf(handlingUnit), signal },
        );
        items.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      return items;
    },
  });
  if (!allowed)
    return <p>Tu rol no tiene acceso a las etiquetas de almacén.</p>;
  return (
    <section id="receipt-labels" className="grid gap-4">
      <style>{`@media print {
      #receipt-labels ul { display: block; column-count: 2; column-gap: 8mm; }
      #receipt-labels li { margin-bottom: 3mm; break-inside: avoid; }
    }`}</style>
      <header
        data-print-controls
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <div>
          <Link
            href="/app/agd/recepcion"
            className="text-sm underline underline-offset-4"
          >
            Volver a recepción
          </Link>
          <ModuleTitle className="mt-2">Etiquetas de recepción</ModuleTitle>
        </div>
        <Button disabled={!labels.data?.length} onClick={() => window.print()}>
          Imprimir etiquetas
        </Button>
      </header>
      <QueryFeedback
        pending={labels.isPending}
        error={labels.error}
        empty={labels.data?.length === 0}
      >
        Esta recepción todavía no tiene unidades etiquetadas.
      </QueryFeedback>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {labels.data?.map((unit) => (
          <Label key={unit.id} unit={unit} />
        ))}
      </ul>
    </section>
  );
}
