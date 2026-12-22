"use client";
import Link from "next/link";
import { useMutation } from "@tanstack/react-query";
import { saved } from "@repo/contracts/ops/messages";
import { Button } from "@repo/ui/components/button";
import { FormError, statusText } from "@/components/forms/fields";
import { api } from "@/lib/api/client";

/** Existencias del contrato en X12 846. */
export function InventoryMessage({ contractId }: { contractId: string }) {
  const send = useMutation({
    mutationFn: () =>
      api(`/v1/agd/contracts/${contractId}/inventory-messages`, {
        method: "POST",
        schema: saved,
      }),
  });
  return (
    <div className="grid justify-items-start gap-2">
      <Button
        type="button"
        variant="outline"
        disabled={send.isPending}
        onClick={() => send.mutate()}
      >
        Generar inventario (846)
      </Button>
      <FormError error={send.error ? statusText(send.error) : ""} />
      {send.isSuccess && (
        <p role="status" className="text-sm">
          Listo. Está en{" "}
          <Link className="underline underline-offset-4" href="/app/mensajes">
            Mensajes
          </Link>
          .
        </p>
      )}
    </div>
  );
}
