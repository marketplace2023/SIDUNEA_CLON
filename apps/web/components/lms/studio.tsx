"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { Certificates } from "./certificates";
import { Bank, Grading } from "./exams";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  studio,
  inputs,
  saved,
  paths,
  type Version,
} from "@repo/contracts/lms/courses";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  inputStyle,
  statusText,
  FormError,
} from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";
const box = "grid min-w-0 gap-4 rounded-xl border bg-card p-5";
const grid = "grid items-end gap-3 sm:grid-cols-2";
type Action = keyof typeof inputs;
type Send = (a: Action, id: string, form: HTMLFormElement) => Promise<void>;
function Editor({ v, send }: { v: Version; send: Send }) {
  const [items, setItems] = useState(() =>
    v.lessons.length ? v.lessons.map((_, i) => i) : [0],
  );
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void send("save", v.id, e.currentTarget);
      }}
    >
      <div className={grid}>
        <Field
          label="Instructor público"
          name="instructor"
          defaultValue={v.instructor}
          required
        />
        <Field
          label="Duración en horas"
          name="hours"
          type="number"
          min="0.01"
          step="0.01"
          defaultValue={v.hours}
          required
        />
        <Field
          label="Nota mínima sobre 100"
          name="passScore"
          type="number"
          min="0"
          max="100"
          step="0.01"
          defaultValue={v.passScore}
          required
        />
        <Field
          label="Requisitos"
          name="requirements"
          defaultValue={v.requirements}
        />
      </div>
      <label>
        Objetivos
        <textarea
          className={inputStyle}
          name="objectives"
          defaultValue={v.objectives}
          required
        />
      </label>
      {items.map((key, i) => {
        const l = v.lessons[key];
        return (
          <fieldset className={box} key={key}>
            <legend className="font-medium">Lección {i + 1}</legend>
            <Field
              label="Título de la lección"
              name="title"
              defaultValue={l?.title}
              required
            />
            <div className={grid}>
              <label>
                Formato
                <select
                  name="kind"
                  className={inputStyle}
                  defaultValue={l?.kind}
                >
                  {["texto", "actividad", "documento", "video"].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <Field
                label="Minutos"
                type="number"
                name="minutes"
                min="1"
                defaultValue={l?.minutes}
                required
              />
            </div>
            <label>
              Contenido o enlace HTTPS para video y documento
              <textarea
                name="body"
                defaultValue={l?.body}
                required
                className={inputStyle}
              />
            </label>
            <Field
              name="rights"
              label="Derechos de uso del recurso"
              defaultValue={l?.rights}
            />
            {items.length > 1 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setItems(items.filter((n) => n !== key))}
              >
                Quitar lección
              </Button>
            )}
          </fieldset>
        );
      })}
      <Button
        variant="outline"
        type="button"
        onClick={() =>
          setItems([...items, Math.max(v.lessons.length, ...items) + 1])
        }
      >
        Añadir lección
      </Button>
      <div className={grid}>
        <Field
          name="validityMonths"
          label="Vigencia en meses (vacío para no vencer)"
          type="number"
          min={1}
          max={600}
          defaultValue={v.validityMonths ?? ""}
        />
        <Field
          name="competencies"
          label="Códigos de competencia separados por comas"
          placeholder="PATIO-01, GRUA-MUELLE"
          defaultValue={v.competencies.join(", ")}
        />
        <Field
          name="maxAttempts"
          label="Intentos por evaluación"
          type="number"
          min="1"
          max="10"
          defaultValue={v.maxAttempts}
          required
        />
        <Field
          name="limit"
          label="Tiempo por intento (min)"
          type="number"
          min="1"
          max="1440"
          defaultValue={v.minutes}
          required
        />
      </div>
      <Field
        label="Consigna de evaluación teórica"
        name="theory"
        defaultValue={v.theory}
        required
      />
      <Field
        label="Evaluación práctica (opcional)"
        name="practice"
        defaultValue={v.practice}
      />
      <label>
        Rúbrica de la práctica (un criterio por línea)
        <textarea
          className={inputStyle}
          name="rubric"
          defaultValue={v.rubric}
        />
      </label>
      <Button>Guardar contenido</Button>
    </form>
  );
}
export function Studio({ review }: { review: boolean }) {
  const { scope } = usePurchasingScope();
  const client = useQueryClient();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [cohort, setCohort] = useState("");
  const [filter, setFilter] = useState("");
  const q = useQuery({
    queryKey: [...scope, "lms", review],
    queryFn: ({ signal }) =>
      api(review ? "/v1/lms/academy" : "/v1/lms/studio", {
        signal,
        schema: studio,
      }),
  });
  async function send(action: Action, id: string, form: HTMLFormElement) {
    setError("");
    setMessage("");
    const data = new FormData(form);
    let body: Record<string, unknown> = Object.fromEntries(data);
    if (action === "save") {
      const lessons = data.getAll("title").map((title, i) => ({
        title,
        kind: data.getAll("kind")[i],
        minutes: Number(data.getAll("minutes")[i]),
        body: data.getAll("body")[i],
        rights: data.getAll("rights")[i],
      }));
      body = {
        lessons,
        ...Object.fromEntries(
          [
            "objectives",
            "requirements",
            "instructor",
            "theory",
            "practice",
            "rubric",
          ].map((k) => [k, data.get(k)]),
        ),
        validityMonths: data.get("validityMonths")
          ? Number(data.get("validityMonths"))
          : null,
        competencies: String(data.get("competencies") ?? "")
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean),
        maxAttempts: Number(data.get("maxAttempts")),
        minutes: Number(data.get("limit")),
        hours: Number(data.get("hours")),
        passScore: Number(data.get("passScore")),
      };
    }
    if (action === "cohort") {
      body.capacity = Number(body.capacity);
      if (!body.listingId) delete body.listingId;
    }
    const result = inputs[action].safeParse(body);
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? "Revisa los campos.");
      return;
    }
    setBusy(true);
    try {
      const item = await api(`/v1/lms/${paths[action].replace(":id", id)}`, {
        schema: saved,
        method: "POST",
        body: result.data,
      });
      if (["create", "cohort", "enroll"].includes(action)) form.reset();
      setMessage("Cambios guardados · " + item.status.replaceAll("_", " "));
      await client.invalidateQueries({ queryKey: [...scope, "lms"] });
      await client.invalidateQueries({ queryKey: ["public-courses"] });
    } catch (e) {
      setError(statusText(e));
    } finally {
      setBusy(false);
    }
  }
  function form(action: Action, label: string, id = "", children?: ReactNode) {
    return (
      <form
        className={children ? grid : ""}
        onSubmit={(e) => {
          e.preventDefault();
          void send(action, id, e.currentTarget);
        }}
      >
        {children}
        <Button
          variant={
            action === "retire" || action === "returnDraft"
              ? "outline"
              : "default"
          }
        >
          {label}
        </Button>
      </form>
    );
  }
  const all = q.data?.versions ?? [];
  const versions = all.filter((v) =>
    [v.title, v.code, v.category, v.status]
      .join(" ")
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  return (
    <div className="grid min-w-0 gap-5">
      <header>
        <ModuleTitle>{review ? "Academia" : "Instructor"}</ModuleTitle>
        <p className="text-sm text-muted-foreground">
          {review
            ? "Revisa las versiones y administra los cupos de cada cohorte."
            : "Prepara el programa y envía la versión guardada a revisión."}
        </p>
      </header>
      {q.isPending && <p>Cargando cursos…</p>}
      <FormError error={q.error ? statusText(q.error) : error} />
      {message && <p role="status">{message}</p>}
      {q.data && (
        <fieldset disabled={busy} className="grid min-w-0 gap-5">
          {review ? <Certificates issuer /> : <Grading />}
          <section className={box}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Seguimiento por cohorte</h2>
              <Button
                type="button"
                variant="outline"
                onClick={() => void q.refetch()}
              >
                Actualizar avance
              </Button>
            </div>
            {!q.data.tracking.length ? (
              <p className="text-sm text-muted-foreground">
                Aún no hay matrículas.
              </p>
            ) : (
              <>
                <label className="text-sm">
                  Cohorte
                  <select
                    className={inputStyle}
                    value={cohort}
                    onChange={(e) => setCohort(e.target.value)}
                  >
                    <option value="">Todas las cohortes</option>
                    {[...new Set(q.data.tracking.map((t) => t.cohort))].map(
                      (code) => (
                        <option key={code}>{code}</option>
                      ),
                    )}
                  </select>
                </label>
                {q.data.tracking
                  .filter((t) => !cohort || t.cohort === cohort)
                  .map((t) => (
                    <div
                      key={t.id}
                      className="grid gap-2 border-t pt-3 text-sm sm:grid-cols-2"
                    >
                      <div>
                        <strong>{t.student}</strong>
                        <p>
                          {t.course} · v{t.version} · {t.cohort}
                        </p>
                      </div>
                      {t.status === "solicitada" ? (
                        review ? (
                          form("activate", "Activar matrícula", t.id)
                        ) : (
                          <span>Por activar</span>
                        )
                      ) : (
                        <div>
                          <progress
                            className="w-full"
                            aria-label={"Avance de " + t.student}
                            value={t.completed}
                            max={t.total}
                          />
                          <p>
                            {t.completed} de {t.total} lecciones ·{" "}
                            {Math.floor(t.seconds / 60)} min {t.seconds % 60} s
                          </p>
                          {t.status === "completada" && (
                            <strong>Curso aprobado</strong>
                          )}
                          {t.status === "no_aprobada" && (
                            <strong>Curso no aprobado</strong>
                          )}
                          {t.ready && (
                            <strong>
                              Contenido completo · Listo para evaluación
                            </strong>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
              </>
            )}
          </section>
          {!review && (
            <section className={box}>
              <h2 className="font-semibold">Nuevo curso</h2>
              {form(
                "create",
                "Crear borrador",
                "",
                <>
                  <Field name="title" label="Título" required />
                  <Field name="category" label="Categoría" required />
                  <Field name="code" label="Código" required />
                  <Field
                    name="slug"
                    label="Enlace público (ej. control-de-patio)"
                    required
                  />
                  <label>
                    Modalidad
                    <select className={inputStyle} name="modality">
                      <option>virtual</option>
                      <option>presencial</option>
                      <option>mixta</option>
                    </select>
                  </label>
                </>,
              )}
              {!q.data.routes.length && (
                <details>
                  <summary className="cursor-pointer">
                    Catálogo inicial de formación
                  </summary>
                  <p className="my-3 text-sm">
                    9 rutas y 24 borradores. Los 20 códigos PROP son propuestas.
                    Revisa la duración, la modalidad y el contenido antes de
                    publicar.
                  </p>
                  {form("bootstrap", "Importar borradores")}
                </details>
              )}
            </section>
          )}
          {q.data.routes.length > 0 && (
            <details className={box}>
              <summary className="cursor-pointer">
                Rutas formativas · {q.data.routes.length}
              </summary>
              {q.data.routes.map((r) => (
                <p key={r.code} className="mt-3 text-sm">
                  {r.code} · {r.title}
                  <br />
                  {r.courses.join(" · ")}
                </p>
              ))}
            </details>
          )}
          <Field
            label="Buscar por título, categoría, código o estado"
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          {!versions.length && <p>No hay versiones para mostrar.</p>}
          {versions.map((v) => (
            <details key={v.id} className={box}>
              <summary className="cursor-pointer break-words font-medium">
                {v.code} · {v.title} · v{v.version} ·{" "}
                {v.status.replaceAll("_", " ")}
              </summary>
              <div className="mt-5 grid gap-4">
                <Bank
                  version={v}
                  editable={!review && v.mine && v.status === "borrador"}
                />
                {!review && v.mine && v.status === "borrador" ? (
                  <>
                    <Editor v={v} send={send} />
                    {v.lessons.length > 0 &&
                      form(
                        "submit",
                        "Enviar versión guardada a revisión",
                        v.id,
                      )}
                  </>
                ) : (
                  <>
                    <p>
                      {v.instructor} · {v.modality} · {v.hours} h · Mínimo{" "}
                      {v.passScore}/100
                    </p>
                    <p>{v.objectives}</p>
                    <p>Requisitos · {v.requirements || "Ninguno"}</p>
                    {v.lessons.map((l, i) => (
                      <div key={i} className="border-l-2 pl-4">
                        <strong>
                          {i + 1}. {l.title} · {l.minutes} min
                        </strong>
                        <p className="whitespace-pre-wrap break-words">
                          {l.body}
                        </p>
                        <small>{l.rights}</small>
                      </div>
                    ))}
                    <p>
                      Vigencia ·{" "}
                      {v.validityMonths
                        ? v.validityMonths + " meses"
                        : "Sin vencimiento"}
                    </p>
                    <p>
                      Competencias ·{" "}
                      {v.competencies.join(", ") || "Sin asignar"}
                    </p>
                    <p>Teoría · {v.theory}</p>
                    {v.practical && (
                      <p>
                        Práctica · {v.practice}
                        <br />
                        Rúbrica · {v.rubric}
                      </p>
                    )}
                  </>
                )}
                {review && v.status === "en_revision" && (
                  <div className="flex flex-wrap gap-2">
                    {v.mine ? (
                      <p>Otra persona debe publicar esta versión.</p>
                    ) : (
                      form("publish", "Publicar versión", v.id)
                    )}
                    {form("returnDraft", "Devolver a borrador", v.id)}
                  </div>
                )}
                {!review &&
                  all.find((x) => x.courseId === v.courseId)?.id === v.id &&
                  ["publicada", "retirada"].includes(v.status) &&
                  form("clone", "Crear nueva versión", v.courseId)}
                {v.status === "publicada" && (
                  <Link className="underline" href={"/cursos/" + v.slug}>
                    Ver ficha pública
                  </Link>
                )}
                {review && v.status === "publicada" && (
                  <>
                    <h3 className="font-medium">Abrir cohorte</h3>
                    {form(
                      "cohort",
                      "Abrir cohorte",
                      "",
                      <>
                        <input type="hidden" name="versionId" value={v.id} />
                        <Field name="code" label="Código de cohorte" required />
                        <label className="text-sm">
                          Oferta del marketplace
                          <select
                            className={inputStyle}
                            name="listingId"
                            defaultValue=""
                          >
                            <option value="">Solo por convenio</option>
                            {q.data?.listings.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.title}
                              </option>
                            ))}
                          </select>
                        </label>
                        <Field
                          type="number"
                          min="1"
                          name="capacity"
                          label="Cupos"
                          required
                        />
                        <Field
                          type="date"
                          name="start"
                          label="Inicio"
                          required
                        />
                        <Field type="date" name="end" label="Fin" required />
                      </>,
                    )}
                    {v.groups.map((g) => (
                      <section key={g.id} className={box}>
                        <h3>
                          {g.code} · {g.start} a {g.end} · {g.enrolled}/
                          {g.capacity} cupos ocupados
                        </h3>
                        {g.enrolled < g.capacity &&
                          form(
                            "enroll",
                            "Matricular",
                            "",
                            <>
                              <input
                                type="hidden"
                                name="cohortId"
                                value={g.id}
                              />
                              <label>
                                Alumno
                                <select
                                  className={inputStyle}
                                  required
                                  name="userId"
                                  defaultValue=""
                                >
                                  <option disabled value="">
                                    Selecciona un alumno activo
                                  </option>
                                  {q.data?.students.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <Field
                                name="agreement"
                                label="Referencia del convenio"
                                required
                              />
                            </>,
                          )}
                      </section>
                    ))}
                    {form("retire", "Retirar del catálogo", v.id)}
                  </>
                )}
              </div>
            </details>
          ))}
        </fieldset>
      )}
    </div>
  );
}
