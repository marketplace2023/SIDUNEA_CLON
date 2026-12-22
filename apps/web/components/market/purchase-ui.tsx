"use client";

import { useState } from "react";
import { useWorkspace } from "@/components/shell/workspace";
import { Button } from "@repo/ui/components/button";
import { FormError, statusText } from "@/components/forms/fields";

export function usePurchasingScope() {
  const profile = useWorkspace();
  return {
    profile,
    scope: [
      profile.active?.organizationId ?? null,
      profile.active?.recintoId ?? null,
      profile.user.id,
    ],
  };
}
export function usePurchaseAction() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function run(
    action: () => Promise<unknown>,
    handle?: (error: unknown) => boolean,
  ) {
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      if (!handle?.(error)) setMessage(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  return { busy, message, run, setMessage };
}
export function QueryFeedback({
  pending,
  error,
  empty,
  children,
}: {
  pending: boolean;
  error: unknown;
  empty?: boolean;
  children?: React.ReactNode;
}) {
  if (pending) return <p role="status">Cargando…</p>;
  if (error) return <FormError error={statusText(error)} />;
  return empty ? (
    <div className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
      {children}
    </div>
  ) : null;
}
export function Pagination({
  cursor,
  next,
  change,
}: {
  cursor?: string;
  next?: string | null;
  change: (value?: string) => void;
}) {
  if (!cursor && !next) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {cursor && (
        <Button variant="outline" onClick={() => change()}>
          Volver al inicio
        </Button>
      )}
      {next && (
        <Button variant="outline" onClick={() => change(next)}>
          Siguiente página
        </Button>
      )}
    </div>
  );
}
export const localTime = (time: string) =>
  new Date(time).toLocaleString("es-VE", { timeZone: "America/Caracas" });
export function instant(local: string) {
  const date = new Date(local + "-04:00");
  return Number.isFinite(date.getTime()) ? date.toISOString() : "";
}
