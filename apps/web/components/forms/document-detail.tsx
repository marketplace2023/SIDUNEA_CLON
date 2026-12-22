"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  documentDetail,
  documentVersion,
  uploadedDocument,
} from "@repo/contracts/documents/documents";
import { organizationResult } from "@repo/contracts/identity/organizations";
import { Button } from "@repo/ui/components/button";
import { api, ApiError } from "@/lib/api/client";
import { FormError, Field, statusText, value } from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";
import { DocumentGrants } from "@/components/forms/document-grants";

export function DocumentDetail({ id }: { id: string }) {
  const me = useWorkspace();
  const scope = [
    me.active?.organizationId ?? null,
    me.active?.recintoId ?? null,
  ];
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number>();
  const query = useQuery({
    queryKey: [...scope, "document", id],
    queryFn: ({ signal }) =>
      api(`/v1/documents/${id}`, { schema: documentDetail, signal }),
  });
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  function review(
    event: FormEvent<HTMLFormElement>,
    version: z.output<typeof documentVersion>,
  ) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const button = (event.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement | null;
    const result = button?.value ?? "aprobado";
    const reason = value(data, "reason").trim();
    void run(async () => {
      await api(`/v1/document-versions/${version.id}/review`, {
        method: "POST",
        schema: documentVersion,
        ifMatch: version.rowVersion,
        body: { result, ...(reason ? { reason } : {}) },
      });
      await query.refetch();
      setNotice("Revisión guardada.");
    });
  }

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const inputs = new FormData(form);
    const file = inputs.get("file");
    const document = query.data?.document;
    if (!document || !(file instanceof File) || !file.size) return;
    if (file.size > 25 * 1024 * 1024) {
      setError("El archivo supera 25 MB.");
      return;
    }
    const validUntil = value(inputs, "expires");
    const payload = new FormData();
    payload.append(
      "metadata",
      JSON.stringify({
        typeCode: document.typeCode,
        title: document.title,
        ...(document.issuerName ? { issuerName: document.issuerName } : {}),
        ...(validUntil ? { validUntil } : {}),
      }),
    );
    payload.append("file", file);
    setProgress(0);
    void run(async () => {
      try {
        await api(`/v1/documents/${id}/versions`, {
          method: "POST",
          schema: uploadedDocument,
          body: payload,
          idempotencyKey: crypto.randomUUID(),
          uploadProgress: setProgress,
        });
        setNotice("Nueva versión enviada a revisión.");
      } catch (error) {
        if (
          !(error instanceof ApiError) ||
          error.problem?.code !== "ANTIVIRUS_UNAVAILABLE"
        )
          throw error;
        setNotice("La nueva versión se revisará cuando vuelva el antivirus.");
      } finally {
        setProgress(undefined);
      }
      form.reset();
      await query.refetch();
    });
  }

  if (query.isPending) return <p role="status">Cargando documento…</p>;
  if (!query.data) return <FormError error={statusText(query.error)} />;
  const data = query.data;
  const isRif =
    data.document.typeCode === "AGD-SEN-DOC-INF-001" &&
    data.links.some(
      (link) =>
        link.entityType === "organization" &&
        link.entityId === me.active?.organizationId &&
        link.purpose === "rif",
    );
  return (
    <section className="max-w-4xl space-y-5">
      <Link className="text-sm underline" href="/app/documentos">
        Volver a documentos
      </Link>
      <div>
        <ModuleTitle>{data.document.title}</ModuleTitle>
        <p className="text-sm text-muted-foreground">
          {data.document.code} · {data.document.issuerName}
        </p>
      </div>
      <FormError error={error} />
      {error && (
        <Button variant="outline" onClick={() => void query.refetch()}>
          Actualizar expediente
        </Button>
      )}
      {notice && (
        <p role="status" className="rounded-lg border p-3 text-sm">
          {notice}
        </p>
      )}
      {data.ownedByCurrentOrganization &&
        me.permissions.includes("docs.document.create") &&
        !data.versions.some((version) =>
          ["en_revision", "cuarentena"].includes(version.status),
        ) && (
          <form
            onSubmit={upload}
            className="grid gap-3 rounded-xl border p-5 sm:grid-cols-2"
          >
            <h2 className="font-medium sm:col-span-2">Cargar nueva versión</h2>
            <Field
              label="Archivo (máximo 25 MB)"
              name="file"
              type="file"
              required
            />
            <Field label="Vigente hasta" name="expires" type="date" />
            <Button type="submit" disabled={busy}>
              {progress === 100 ? "Comprobando el archivo…" : "Cargar versión"}
            </Button>
            {progress !== undefined && (
              <progress
                aria-label="Progreso de la carga"
                max={100}
                value={progress}
                className="w-full"
              />
            )}
          </form>
        )}
      <ul className="divide-y rounded-xl border">
        {data.versions.map((version) => (
          <li key={version.id} className="space-y-3 p-5">
            <h2 className="font-medium">
              Versión {version.versionNo} ·{" "}
              {version.status.replaceAll("_", " ")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {version.originalName}
              {version.validUntil ? " · Vence " + version.validUntil : ""}
            </p>
            {data.reviews
              .filter(
                (review) => review.versionId === version.id && review.reason,
              )
              .map((review) => (
                <p className="text-sm" key={review.id}>
                  {review.result} · {review.reason}
                </p>
              ))}
            {!["recibido", "cuarentena", "rechazado", "normalizado"].includes(
              version.status,
            ) && (
              <div className="flex flex-wrap gap-3 text-sm">
                <a
                  className="underline"
                  href={`/v1/document-versions/${version.id}/content`}
                >
                  Descargar original
                </a>
                {["application/pdf", "image/png", "image/jpeg"].includes(
                  version.mimeType,
                ) && (
                  <a
                    className="underline"
                    target="_blank"
                    rel="noopener noreferrer"
                    href={`/v1/document-versions/${version.id}/content?inline=1`}
                  >
                    Abrir vista previa
                  </a>
                )}
              </div>
            )}
            {data.ownedByCurrentOrganization &&
              version.status === "en_revision" &&
              isRif &&
              me.permissions.includes("identity.org.manage") && (
                <div>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const org = await api("/v1/organizations/current", {
                          schema: organizationResult,
                        });
                        await api("/v1/organizations/current/submit", {
                          method: "POST",
                          schema: organizationResult,
                          ifMatch: org.rowVersion,
                          body: { rifVersionId: version.id },
                        });
                        setNotice("Empresa enviada para revisión.");
                      })
                    }
                  >
                    Enviar RIF a revisión de empresa
                  </Button>
                </div>
              )}
            {!isRif &&
              data.ownedByCurrentOrganization &&
              version.status === "en_revision" &&
              me.permissions.includes("docs.evidence.review") &&
              version.uploadedBy !== me.user.id && (
                <form
                  onSubmit={(event) => review(event, version)}
                  className="space-y-2"
                >
                  <Field
                    label="Motivo (obligatorio para observar)"
                    name="reason"
                    maxLength={1000}
                  />
                  <div className="flex gap-2">
                    <Button type="submit" value="aprobado" disabled={busy}>
                      Aprobar
                    </Button>
                    <Button
                      type="submit"
                      value="observado"
                      variant="outline"
                      disabled={busy}
                    >
                      Observar
                    </Button>
                  </div>
                </form>
              )}
          </li>
        ))}
      </ul>
      {data.ownedByCurrentOrganization && <DocumentGrants documentId={id} />}
    </section>
  );
}
