"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { pageOf } from "@repo/contracts/common/page";
import { documentRecord } from "@repo/contracts/documents/documents";
import { Button } from "@repo/ui/components/button";
import { FormError, statusText } from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";
import { api } from "@/lib/api/client";

export default function ReviewQueue() {
  const profile = useWorkspace();
  const [cursor, setCursor] = useState<string>();
  const allowed = profile.permissions.includes("docs.evidence.review");
  const params = new URLSearchParams({ status: "en_revision" });
  if (cursor) params.set("cursor", cursor);
  const queue = useQuery({
    queryKey: [
      profile.active?.organizationId ?? null,
      profile.active?.recintoId ?? null,
      "document-review",
      cursor,
    ],
    enabled: allowed,
    queryFn: ({ signal }) =>
      api(`/v1/documents?${params}`, {
        schema: pageOf(documentRecord),
        signal,
      }),
  });
  return (
    <section className="space-y-5">
      <ModuleTitle>Revisión documental</ModuleTitle>
      {!allowed ? (
        <p>Tu cuenta no tiene permiso para revisar documentos.</p>
      ) : (
        <>
          <FormError error={queue.error ? statusText(queue.error) : ""} />
          {queue.isPending && <p role="status">Cargando expedientes…</p>}
          {queue.data?.items.length === 0 && (
            <p>No hay documentos pendientes de revisión.</p>
          )}
          <ul className="divide-y rounded-xl border [&:empty]:hidden">
            {queue.data?.items.map((document) => (
              <li className="space-y-1 p-4" key={document.id}>
                <Link
                  className="font-medium underline"
                  href={`/app/documentos/${document.id}`}
                >
                  {document.title}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {document.code}
                  {document.issuerName ? ` · ${document.issuerName}` : ""}
                </p>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {cursor && (
              <Button variant="outline" onClick={() => setCursor(undefined)}>
                Volver al inicio
              </Button>
            )}
            {queue.data?.nextCursor && (
              <Button
                variant="outline"
                onClick={() => setCursor(queue.data?.nextCursor ?? undefined)}
              >
                Siguiente página
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
