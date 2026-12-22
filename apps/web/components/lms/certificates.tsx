"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  certificates,
  records,
  validateRecord,
  configure,
} from "@repo/contracts/lms/certificates";
import { saved } from "@repo/contracts/lms/courses";
import { Button } from "@repo/ui/components/button";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import {
  Field,
  inputStyle,
  FormError,
  statusText,
} from "@/components/forms/fields";
import { api } from "@/lib/api/client";
const panel =
  "grid min-w-0 gap-4 rounded-xl border bg-card p-5 text-sm wrap-anywhere";
export function Certificates({
  issuer = false,
  pending = [],
}: {
  issuer?: boolean;
  pending?: string[];
}) {
  const { scope } = usePurchasingScope();
  const [confirm, setConfirm] = useState("");
  const q = useQuery({
    queryKey: [...scope, "lms", "certificates", issuer],
    staleTime: 0,
    queryFn: ({ signal }) =>
      api(issuer ? "/v1/lms/academy/certificates" : "/v1/lms/certificates", {
        schema: certificates,
        signal,
      }),
    refetchInterval: (query) =>
      pending.some(
        (id) => !query.state.data?.some((c) => c.enrollmentId === id),
      )
        ? 6000
        : false,
  });
  const mutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api(`/v1/lms/certificates/${id}/revoke`, {
        method: "POST",
        schema: saved,
        body: { reason },
      }),
    onSuccess: async () => {
      setConfirm("");
      await q.refetch();
    },
  });
  return (
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {issuer ? "Constancias emitidas" : "Mis constancias"}
        </h2>
        <Button
          type="button"
          variant="outline"
          onClick={() => void q.refetch()}
        >
          Actualizar constancias
        </Button>
      </div>
      {q.error && <FormError error={statusText(q.error)} />}
      {q.data &&
        pending.some((id) => !q.data.some((c) => c.enrollmentId === id)) && (
          <p>Generando la constancia del curso aprobado…</p>
        )}
      {q.data?.length === 0 && !pending.length && (
        <p>Aún no hay constancias.</p>
      )}
      {q.data?.map((c) => (
        <article key={c.id} className="grid gap-2 border-t pt-4">
          <p className="font-medium">
            {c.course} · {c.status}
          </p>
          <p>
            {c.holder} · {c.code}
          </p>
          <p>
            Emitida el {c.issuedOn} ·{" "}
            {c.validUntil ? "Válida hasta " + c.validUntil : "Sin vencimiento"}
          </p>
          {c.competencies.length > 0 && (
            <p>Competencias para validación · {c.competencies.join(", ")}</p>
          )}
          <p>
            Código de verificación ·{" "}
            <code className="select-all">{c.verificationCode}</code>
          </p>
          <div className="flex flex-wrap gap-4">
            {c.status === "vigente" && (
              <a
                className="underline"
                href={`/v1/lms/certificates/${c.id}/pdf`}
              >
                Descargar constancia PDF
              </a>
            )}
            <Link
              className="underline"
              href={"/constancias/" + c.verificationCode}
            >
              Verificación pública
            </Link>
          </div>
          {c.reason && <p>Motivo de revocación · {c.reason}</p>}
          {issuer &&
            c.status !== "revocada" &&
            (confirm !== c.id ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirm(c.id)}
              >
                Revocar constancia
              </Button>
            ) : (
              <form
                className="grid gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  mutation.mutate({
                    id: c.id,
                    reason: String(new FormData(e.currentTarget).get("reason")),
                  });
                }}
              >
                <Field
                  required
                  name="reason"
                  label="Motivo de revocación"
                  minLength={3}
                  maxLength={1000}
                />
                <p>
                  También se revocarán las competencias validadas con esta
                  constancia.
                </p>
                <Button variant="destructive" disabled={mutation.isPending}>
                  Confirmar revocación
                </Button>
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => setConfirm("")}
                >
                  Cancelar
                </Button>
              </form>
            ))}
        </article>
      ))}
      {mutation.error && <FormError error={statusText(mutation.error)} />}
    </section>
  );
}
export function Competencies() {
  const { scope } = usePurchasingScope();
  const [error, setError] = useState("");
  const q = useQuery({
    queryKey: [...scope, "lms", "records"],
    queryFn: ({ signal }) =>
      api("/v1/lms/competencies/records", { schema: records, signal }),
  });
  const mutation = useMutation({
    mutationFn: (body: object) =>
      api("/v1/lms/competencies/records", {
        method: "POST",
        body,
        schema: saved,
      }),
    onSuccess: () => q.refetch(),
  });
  const matrix = useMutation({
    mutationFn: (body: object) =>
      api("/v1/lms/competencies/matrix", {
        method: "POST",
        body,
        schema: saved,
      }),
    onSuccess: () => q.refetch(),
  });
  function save(form: HTMLFormElement, kind: string) {
    const data = Object.fromEntries(new FormData(form));
    const parsed = configure.safeParse({
      ...data,
      kind,
      ...(kind === "position"
        ? {
            codes: String(data.codes)
              .toUpperCase()
              .trim()
              .split(/[,\s]+/),
          }
        : {}),
      ...(data.code ? { code: String(data.code).trim().toUpperCase() } : {}),
    });
    setError(
      parsed.success
        ? ""
        : "Revisa los datos. Usa códigos de 2 a 50 letras, números, guiones o guiones bajos.",
    );
    if (parsed.success)
      matrix.mutate(parsed.data, { onSuccess: () => form.reset() });
  }
  const gaps = q.data?.gaps ?? [];
  return (
    <section className={panel}>
      <h2 className="text-lg font-semibold">Competencias profesionales</h2>
      <h3 className="font-semibold">Matriz por puesto</h3>
      <p>
        {
          gaps.filter((r) => !["vigente", "vence pronto"].includes(r.status))
            .length
        }{" "}
        brechas · {gaps.filter((r) => r.status === "vence pronto").length}{" "}
        vencimientos en los próximos 30 días
      </p>
      {gaps.map((r, i) => (
        <article
          key={r.assignment + r.code}
          className="grid gap-1 border-t pt-3"
        >
          <strong>
            {r.name} · {r.position}
          </strong>
          <p>
            {r.code} · {r.status}
            {r.until ? " · " + r.until : ""}
          </p>
          <p>
            Cursos publicados · {r.courses.join(", ") || "Sin cursos asociados"}
          </p>
          {gaps[i + 1]?.assignment !== r.assignment && (
            <Button
              variant="outline"
              disabled={matrix.isPending}
              onClick={() =>
                matrix.mutate({ kind: "remove", assignmentId: r.assignment })
              }
            >
              Retirar del puesto
            </Button>
          )}
        </article>
      ))}
      <details>
        <summary className="cursor-pointer font-medium">
          Puestos y asignaciones
        </summary>
        {q.data?.positions.map((p) => (
          <p key={p.id}>
            {p.code} · {p.name} · {p.codes.join(", ")}
          </p>
        ))}
        <form
          className="grid gap-3 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            save(e.currentTarget, "position");
          }}
        >
          <p>
            Reutilizar el código de un puesto actualiza sus requisitos para
            todos los asignados.
          </p>
          <Field label="Código del puesto" name="code" required />
          <Field label="Nombre del puesto" name="name" required />
          <Field
            label="Competencias separadas por comas"
            name="codes"
            required
          />
          <Button disabled={matrix.isPending}>Guardar puesto</Button>
        </form>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            save(e.currentTarget, "assign");
          }}
        >
          <label>
            Puesto
            <select className={inputStyle} name="positionId" required>
              {q.data?.positions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Personal
            <select className={inputStyle} name="userId" required>
              {q.data?.members.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <Button disabled={matrix.isPending}>Asignar puesto</Button>
        </form>
      </details>
      <details>
        <summary className="cursor-pointer font-medium">
          Requisitos de tareas críticas
        </summary>
        {q.data?.rules.map((r) => (
          <p key={r.permission + r.code}>
            {r.permission} · {r.code} ·{" "}
            {r.active ? "Obligatoria" : "Programada"} desde {r.from}
          </p>
        ))}
        <form
          className="grid gap-3 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            save(e.currentTarget, "rule");
          }}
        >
          <p>
            Desde la fecha indicada se bloqueará la tarea para quienes carezcan
            de la competencia vigente.
          </p>
          <label>
            Tarea
            <select className={inputStyle} name="permission">
              <option value="tos.job.manage">Operar equipo por turno</option>
              <option value="tos.cargo.operate">Carga y descarga</option>
              <option value="tos.yard.operate">Ubicación en patio</option>
            </select>
          </label>
          <Field label="Competencia obligatoria" name="code" required />
          <Field label="Exigir desde" type="date" name="from" required />
          <Button disabled={matrix.isPending}>Establecer requisito</Button>
        </form>
      </details>
      <FormError error={matrix.error ? statusText(matrix.error) : ""} />
      <h3 className="font-semibold">Validación de constancias</h3>
      <p>
        Valida la formación de un miembro de la organización con los códigos de
        su constancia vigente.
      </p>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          const result = validateRecord.safeParse({
            userId: data.get("userId"),
            code: String(data.get("code")).trim().toLowerCase(),
            competencyCode: String(data.get("competencyCode"))
              .trim()
              .toUpperCase(),
          });
          if (!result.success) {
            setError("Revisa los códigos de la constancia y la competencia.");
            return;
          }
          setError("");
          mutation.mutate(result.data, { onSuccess: () => form.reset() });
        }}
      >
        <label>
          Miembro
          <select name="userId" required defaultValue="" className={inputStyle}>
            <option value="" disabled>
              Selecciona un miembro
            </option>
            {q.data?.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <Field label="Código de verificación" name="code" required />
        <Field label="Código de competencia" name="competencyCode" required />
        <Button disabled={mutation.isPending}>Validar competencia</Button>
      </form>
      <FormError
        error={
          error ||
          (q.error || mutation.error
            ? statusText(q.error ?? mutation.error)
            : "")
        }
      />
      {q.data?.items.map((r) => (
        <article className="border-t pt-3" key={r.id}>
          {r.name} · {r.code} · {r.status} · {r.validUntil ?? "Sin vencimiento"}
          {r.status === "vigente" && (
            <details>
              <summary className="cursor-pointer">Revocar competencia</summary>
              <form
                className="grid gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  save(e.currentTarget, "revoke");
                }}
              >
                <input type="hidden" name="recordId" value={r.id} />
                <Field label="Motivo" name="reason" required minLength={3} />
                <Button disabled={matrix.isPending}>
                  Confirmar revocación
                </Button>
              </form>
            </details>
          )}
        </article>
      ))}
    </section>
  );
}
