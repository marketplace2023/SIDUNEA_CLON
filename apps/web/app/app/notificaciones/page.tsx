"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { pageOf } from "@repo/contracts/common/page";
import { notificationRecord } from "@repo/contracts/ops/operations";
import { Button } from "@repo/ui/components/button";
import { api } from "@/lib/api/client";
import { FormError, statusText } from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";
export default function NotificationsPage() {
  const me = useWorkspace();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string>();
  const [cursor, setCursor] = useState<string>();
  const notices = useQuery({
    queryKey: [
      me.active?.organizationId ?? null,
      me.active?.recintoId ?? null,
      "notices",
      cursor,
    ],
    queryFn: ({ signal }) =>
      api(
        cursor
          ? `/v1/notifications?cursor=${encodeURIComponent(cursor)}`
          : "/v1/notifications",
        { schema: pageOf(notificationRecord), signal },
      ),
  });
  async function mark(id: string) {
    setBusy(id);
    setError("");
    try {
      await api(`/v1/notifications/${id}/read`, {
        method: "POST",
        schema: z.void(),
      });
      await notices.refetch();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <section className="max-w-3xl space-y-5">
      <ModuleTitle>Avisos</ModuleTitle>
      <FormError error={error} />
      {notices.isPending ? (
        <p role="status">Cargando avisos…</p>
      ) : notices.error ? (
        <FormError error={statusText(notices.error)} />
      ) : notices.data?.items.length ? (
        <ul className="divide-y rounded-xl border">
          {notices.data.items.map((item) => (
            <li key={item.id} className="space-y-2 p-4">
              <h2 className="font-medium">{item.title}</h2>
              <p className="text-sm text-muted-foreground">{item.body}</p>
              {item.entityType === "support_ticket" && item.entityId && (
                <Link
                  className="block text-sm underline underline-offset-4"
                  href={`/app/soporte?ticket=${encodeURIComponent(item.entityId)}`}
                >
                  Ver ticket
                </Link>
              )}
              {item.readAt ? (
                <span className="text-xs">Leído</span>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!!busy}
                  onClick={() => void mark(item.id)}
                >
                  Marcar como leído
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>No hay avisos en este contexto.</p>
      )}
      <div className="flex gap-2">
        {cursor && (
          <Button variant="outline" onClick={() => setCursor(undefined)}>
            Volver al inicio
          </Button>
        )}
        {notices.data?.nextCursor && (
          <Button
            variant="outline"
            onClick={() => setCursor(notices.data?.nextCursor ?? undefined)}
          >
            Ver más
          </Button>
        )}
      </div>
    </section>
  );
}
