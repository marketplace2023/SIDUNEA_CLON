"use client";

import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { z } from "zod";
import { pageOf } from "@repo/contracts/common/page";
import {
  authorizationBody,
  authorizationDecision,
  authorizationRecord,
} from "@repo/contracts/documents/authorizations";
import {
  documentRecord,
  documentVersion,
} from "@repo/contracts/documents/documents";
import type { recintoResult } from "@repo/contracts/identity/recintos";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
  value,
} from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";
import { api } from "@/lib/api/client";

type Authorization = z.output<typeof authorizationRecord>;
export function Authorizations({
  platform = false,
  sites = [],
}: {
  platform?: boolean;
  sites?: z.output<typeof recintoResult>[];
}) {
  const profile = useWorkspace();
  const scope = [
    profile.active?.organizationId ?? null,
    profile.active?.recintoId ?? null,
  ];
  const [documentId, setDocumentId] = useState("");
  const [cursor, setCursor] = useState<string>();
  const [filter, setFilter] = useState("");
  const [renewal, setRenewal] = useState<Authorization>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = platform
    ? "/v1/platform/org-authorizations"
    : "/v1/org-authorizations";
  const permissions = profile.permissions;
  const allowed = permissions.includes(
    platform ? "identity.authorization.review" : "identity.recinto.manage",
  );
  const list = useQuery({
    queryKey: [...scope, path, cursor],
    enabled: allowed,
    queryFn: ({ signal }) =>
      api(cursor ? `${path}?cursor=${cursor}` : path, {
        schema: pageOf(authorizationRecord),
        signal,
      }),
  });
  const documents = useQuery({
    queryKey: [...scope, "authorization-documents", filter],
    enabled: allowed && !platform,
    queryFn: ({ signal }) =>
      api(
        `/v1/documents?status=en_revision&limit=50&${new URLSearchParams(filter ? { search: filter } : {})}`,
        {
          schema: pageOf(documentRecord),
          signal,
        },
      ),
  });
  const versions = useQuery({
    queryKey: [...scope, "authorization-evidence", documentId],
    enabled: allowed && !platform && !!documentId,
    queryFn: ({ signal }) =>
      api(`/v1/documents/${documentId}`, {
        schema: z.object({ versions: z.array(documentVersion) }),
        signal,
      }),
  });
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await list.refetch();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const input = authorizationBody.safeParse({
      recintoId: renewal ? renewal.recintoId : value(data, "site") || null,
      kind: renewal?.kind ?? value(data, "kind"),
      number: value(data, "number"),
      issuedBy: value(data, "issuer"),
      validFrom: value(data, "start"),
      validUntil: value(data, "end") || null,
      documentVersionId: value(data, "evidence"),
      ...(renewal ? { replacesId: renewal.id } : {}),
    });
    if (!input.success) {
      setError(
        input.error.issues[0]?.message ??
          "Revisa los datos de la habilitación.",
      );
      return;
    }
    void run(async () => {
      await api("/v1/org-authorizations", {
        method: "POST",
        schema: authorizationRecord,
        body: input.data,
      });
      setRenewal(undefined);
      setDocumentId("");
      form.reset();
    });
  }
  function review(event: FormEvent<HTMLFormElement>, record: Authorization) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const button = (event.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement | null;
    const input = authorizationDecision.safeParse({
      result: button?.value ?? "vigente",
      documentVersionId: record.documentVersionId,
      evidenceRowVersion: record.evidenceRowVersion,
      ...(value(data, "reason").trim()
        ? { reason: value(data, "reason").trim() }
        : {}),
    });
    if (!input.success) {
      setError(
        input.error.issues[0]?.message ?? "Revisa los datos de la decisión.",
      );
      return;
    }
    void run(() =>
      api(`/v1/platform/org-authorizations/${record.id}/review`, {
        method: "POST",
        schema: authorizationRecord,
        ifMatch: record.rowVersion,
        body: input.data,
      }),
    );
  }
  if (!allowed) return null;
  return (
    <section
      className="space-y-4 rounded-xl border p-5"
      aria-label="Habilitaciones"
    >
      <h2 className="font-semibold">
        {platform ? "Habilitaciones en revisión" : "Habilitaciones"}
      </h2>
      <FormError error={error || (list.error ? statusText(list.error) : "")} />
      {list.isPending && <p role="status">Cargando habilitaciones…</p>}
      {list.data?.items.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {platform
            ? "No hay habilitaciones pendientes."
            : "Carga el respaldo en Documentos para enviar una habilitación."}
        </p>
      )}
      <ul className="divide-y">
        {list.data?.items.map((item) => (
          <li key={item.id} className="space-y-2 py-3">
            <p>
              <strong>{item.kind}</strong> · {item.number} · {item.status}
            </p>
            <p className="text-sm text-muted-foreground">
              {item.issuedBy} · {item.validFrom}
              {item.validUntil ? ` a ${item.validUntil}` : ""}
            </p>
            {item.documentId && (!platform || item.evidenceRowVersion) && (
              <Link
                href={`/app/documentos/${item.documentId}`}
                className="text-sm underline"
              >
                Expediente de respaldo
              </Link>
            )}
            {platform &&
              item.status === "pendiente" &&
              (item.evidenceRowVersion ? (
                <form
                  className="space-y-2"
                  onSubmit={(event) => review(event, item)}
                >
                  <Field
                    name="reason"
                    label="Motivo (obligatorio para rechazar)"
                    maxLength={1000}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" value="vigente" disabled={busy}>
                      Aprobar
                    </Button>
                    <Button
                      type="submit"
                      variant="outline"
                      value="revocada"
                      disabled={busy}
                    >
                      Rechazar
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="text-sm">
                  El acceso al respaldo venció. La empresa puede reenviarlo.
                </p>
              ))}
            {!platform && item.status === "vencida" && (
              <Button variant="outline" onClick={() => setRenewal(item)}>
                Preparar renovación
              </Button>
            )}
            {!platform && item.status === "pendiente" && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    api(`/v1/org-authorizations/${item.id}/submit`, {
                      method: "POST",
                      schema: authorizationRecord,
                      ifMatch: item.rowVersion,
                    }),
                  )
                }
              >
                Reenviar revisión
              </Button>
            )}
          </li>
        ))}
      </ul>
      {(cursor || list.data?.nextCursor) && (
        <div className="flex gap-2">
          {cursor && (
            <Button variant="outline" onClick={() => setCursor(undefined)}>
              Volver al inicio
            </Button>
          )}
          {list.data?.nextCursor && (
            <Button
              variant="outline"
              onClick={() => setCursor(list.data?.nextCursor ?? undefined)}
            >
              Siguiente página
            </Button>
          )}
        </div>
      )}
      {!platform && (
        <div className="space-y-3 border-t pt-4">
          <h3 className="text-sm font-medium">
            {renewal
              ? `Renovar habilitación ${renewal.number}`
              : "Enviar habilitación"}
          </h3>
          {renewal && (
            <Button variant="ghost" onClick={() => setRenewal(undefined)}>
              Cancelar renovación
            </Button>
          )}
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setFilter(
                value(new FormData(event.currentTarget), "search").trim(),
              );
              setDocumentId("");
            }}
          >
            <Field name="search" label="Buscar respaldo por título" />
            <Button type="submit" variant="outline">
              Buscar
            </Button>
          </form>
          <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
            {!renewal && (
              <>
                <label className="space-y-1 text-sm font-medium">
                  <span>Recinto</span>
                  <select
                    className={inputStyle}
                    name="site"
                    defaultValue={profile.active?.recintoId ?? ""}
                    required={!!profile.active?.recintoId}
                  >
                    {!profile.active?.recintoId && (
                      <option value="">Toda la empresa</option>
                    )}
                    {sites
                      .filter((site) => site.active)
                      .map((site) => (
                        <option key={site.id} value={site.id}>
                          {site.name}
                        </option>
                      ))}
                  </select>
                </label>
                <Field
                  name="kind"
                  label="Clase de habilitación"
                  required
                  maxLength={180}
                />
              </>
            )}
            <Field name="number" label="Número" required maxLength={180} />
            <Field name="issuer" label="Emisor" required maxLength={180} />
            <Field name="start" label="Vigente desde" type="date" required />
            <Field name="end" label="Vigente hasta (opcional)" type="date" />
            <label className="space-y-1 text-sm font-medium">
              <span>Documento de respaldo</span>
              <select
                className={inputStyle}
                value={documentId}
                onChange={(event) => setDocumentId(event.target.value)}
                required
              >
                <option value="">Selecciona un documento</option>
                {documents.data?.items
                  .filter((item) => item.typeCode !== "AGD-SEN-DOC-INF-001")
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title} · {item.code}
                    </option>
                  ))}
              </select>
            </label>
            <label className="space-y-1 text-sm font-medium">
              <span>Versión del respaldo</span>
              <select
                key={documentId}
                className={inputStyle}
                name="evidence"
                defaultValue=""
                required
              >
                <option value="">Selecciona una versión</option>
                {versions.data?.versions
                  .filter((item) => item.status === "en_revision")
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      Versión {item.versionNo} · {item.originalName}
                    </option>
                  ))}
              </select>
            </label>
            <FormError
              error={
                documents.error
                  ? statusText(documents.error)
                  : versions.error
                    ? statusText(versions.error)
                    : ""
              }
            />
            <Button
              className="sm:col-span-2"
              type="submit"
              disabled={busy || !documentId}
            >
              Enviar a revisión
            </Button>
          </form>
        </div>
      )}
    </section>
  );
}
