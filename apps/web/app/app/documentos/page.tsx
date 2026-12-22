"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  docTypeValue,
  documentRecord,
  uploadedDocument,
} from "@repo/contracts/documents/documents";
import { pageOf } from "@repo/contracts/common/page";
import { Button } from "@repo/ui/components/button";
import { api, ApiError } from "@/lib/api/client";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
  value,
} from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";

export default function DocumentsPage() {
  const me = useWorkspace();
  const scope = [
    me.active?.organizationId ?? null,
    me.active?.recintoId ?? null,
  ];
  const canCreate = me.permissions.includes("docs.document.create");
  const [filter, setFilter] = useState("");
  const [cursor, setCursor] = useState<string>();
  const [type, setType] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [destination, setDestination] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const query = new URLSearchParams();
  if (filter) query.set("search", filter);
  if (cursor) query.set("cursor", cursor);
  const list = useQuery({
    queryKey: [...scope, "documents", filter, cursor],
    queryFn: ({ signal }) =>
      api(`/v1/documents?${query}`, { schema: pageOf(documentRecord), signal }),
  });
  const types = useQuery({
    queryKey: [...scope, "document-types"],
    enabled: canCreate,
    queryFn: ({ signal }) =>
      api("/v1/document-types", { schema: z.array(docTypeValue), signal }),
  });
  const selected = types.data?.find((item) => item.code === type);
  const rif = type === "AGD-SEN-DOC-INF-001";

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setDestination(undefined);
    if (!me.active) return;
    const form = event.currentTarget,
      data = new FormData(form);
    const file = data.get("file");
    if (!(file instanceof File) || !file.size) return;
    if (file.size > 25 * 1024 * 1024) {
      setError("El archivo supera 25 MB.");
      return;
    }
    setBusy(true);
    setProgress(0);
    const payload = new FormData();
    payload.append(
      "metadata",
      JSON.stringify({
        typeCode: type,
        title: value(data, "title"),
        ...(value(data, "issuer") ? { issuerName: value(data, "issuer") } : {}),
        ...(value(data, "until") ? { validUntil: value(data, "until") } : {}),
        ...(rif
          ? {
              link: {
                entityType: "organization",
                entityId: me.active.organizationId,
                purpose: "rif",
              },
            }
          : {}),
      }),
    );
    payload.append("file", file);
    try {
      const result = await api("/v1/documents", {
        method: "POST",
        schema: uploadedDocument,
        body: payload,
        idempotencyKey: crypto.randomUUID(),
        uploadProgress: setProgress,
      });
      setDestination(result.documentId);
      setNotice("Documento cargado y listo para revisión.");
      form.reset();
      setType("");
      await list.refetch();
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.problem?.code === "ANTIVIRUS_UNAVAILABLE"
      ) {
        setNotice(
          "El documento está en cuarentena. Se revisará cuando el antivirus vuelva a estar disponible.",
        );
        setDestination(error.problem.documentId);
        await list.refetch();
      } else setError(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-5">
      <ModuleTitle>Documentos</ModuleTitle>
      <FormError error={error} />
      {notice && (
        <p role="status" className="rounded-lg border p-3 text-sm">
          {notice}{" "}
          {destination && (
            <Link className="underline" href={`/app/documentos/${destination}`}>
              Abrir documento
            </Link>
          )}
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <section className="space-y-4 rounded-xl border p-5">
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setCursor(undefined);
              setFilter(
                value(new FormData(event.currentTarget), "search").trim(),
              );
            }}
          >
            <Field label="Buscar por título o número" name="search" />
            <Button type="submit" variant="outline">
              Buscar
            </Button>
          </form>
          {list.isPending ? (
            <p role="status">Cargando documentos…</p>
          ) : list.error ? (
            <FormError error={statusText(list.error)} />
          ) : list.data?.items.length ? (
            <ul className="divide-y">
              {list.data.items.map((row) => (
                <li key={row.id} className="py-3">
                  <Link
                    className="font-medium underline"
                    href={`/app/documentos/${row.id}`}
                  >
                    {row.title}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    {row.code} · {row.typeCode}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No hay documentos que coincidan con la búsqueda.
            </p>
          )}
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
                Ver más
              </Button>
            )}
          </div>
        </section>
        {canCreate && (
          <form
            className="grid content-start gap-4 rounded-xl border p-5"
            onSubmit={upload}
          >
            <h2 className="font-semibold">Cargar documento</h2>
            <label className="grid gap-1.5 text-sm font-medium">
              Tipo documental
              <select
                required
                value={type}
                onChange={(event) => setType(event.target.value)}
                className={inputStyle}
              >
                <option value="">Selecciona el tipo</option>
                {types.data?.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            {types.error && <FormError error={statusText(types.error)} />}
            <Field label="Título" name="title" required maxLength={180} />
            <Field
              label="Emisor"
              name="issuer"
              required={selected?.requiresIssuer}
            />
            <Field
              label="Fecha de vencimiento"
              name="until"
              type="date"
              required={selected?.requiresExpiry}
            />
            <Field
              label="Archivo (máximo 25 MB)"
              name="file"
              type="file"
              required
              accept=".pdf,.jpg,.jpeg,.png,.xml,.xlsx"
            />
            {rif && (
              <p className="text-sm text-muted-foreground">
                El RIF se vincula a la organización activa.
              </p>
            )}
            <Button type="submit" disabled={busy}>
              {busy
                ? progress === 100
                  ? "Comprobando el archivo…"
                  : "Cargando…"
                : "Cargar documento"}
            </Button>
            {busy && (
              <progress
                aria-label="Progreso de la carga"
                max={100}
                value={progress}
                className="w-full"
              />
            )}
          </form>
        )}
      </div>
    </section>
  );
}
