"use client";
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
} from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";
import {
  bank,
  edit,
  exams,
  grading,
  result,
  type Question,
  type Exam,
} from "@repo/contracts/lms/exams";
import type { StudyCourse, Version } from "@repo/contracts/lms/courses";

const panel = "grid min-w-0 gap-3 rounded-lg border p-4 text-sm wrap-anywhere";
const names = {
  unica: "Selección única",
  multiple: "Selección múltiple",
  verdadero_falso: "Verdadero o falso",
  abierta: "Abierta",
};
function useAction() {
  const client = useQueryClient();
  const { scope } = usePurchasingScope();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body: object }) =>
      api(`/v1/lms/${path}`, { method: "POST", body, schema: result }),
    onSettled: () => client.invalidateQueries({ queryKey: [...scope, "lms"] }),
  });
}
function QuestionForm({
  current,
  version,
  close,
}: {
  current?: Question;
  version: string;
  close: () => void;
}) {
  const [kind, setKind] = useState<string>(current?.kind ?? "unica");
  const [error, setError] = useState("");
  const action = useAction();
  return (
    <form
      className={panel}
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const options =
          kind === "abierta"
            ? []
            : kind === "verdadero_falso"
              ? ["Verdadero", "Falso"]
              : String(f.get("options"))
                  .split("\n")
                  .map((s) => s.trim())
                  .filter(Boolean);
        const key =
          kind === "abierta"
            ? []
            : String(f.get("key"))
                .split(",")
                .map((n) => Number(n.trim()) - 1);
        const parsed = edit.safeParse({
          previousId: current?.id,
          options,
          key,
          kind,
          level: Number(f.get("level")),
          topic: f.get("topic"),
          prompt: f.get("prompt"),
        });
        if (!parsed.success) {
          setError(
            "Revisa las opciones y los números de respuesta. Deben corresponder a las líneas de la lista.",
          );
          return;
        }
        setError("");
        action.mutate(
          {
            path: "course-versions/" + version + "/questions",
            body: parsed.data,
          },
          { onSuccess: close },
        );
      }}
    >
      <label>
        Tipo de pregunta
        <select
          className={inputStyle}
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          {Object.entries(names).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <Field
        label="Tema"
        name="topic"
        required
        maxLength={150}
        defaultValue={current?.topic}
      />
      <Field
        label="Nivel de dificultad (1 a 3)"
        name="level"
        type="number"
        required
        min="1"
        max="3"
        defaultValue={current?.level ?? 1}
      />
      <label>
        Enunciado
        <textarea
          className={inputStyle}
          required
          name="prompt"
          defaultValue={current?.prompt}
        />
      </label>
      {kind !== "abierta" && (
        <>
          {kind === "verdadero_falso" ? (
            <p>1. Verdadero · 2. Falso</p>
          ) : (
            <label>
              Opciones (una por línea)
              <textarea
                className={inputStyle}
                required
                name="options"
                defaultValue={current?.options.join("\n")}
              />
            </label>
          )}
          <Field
            name="key"
            required
            autoComplete="off"
            label={
              kind === "multiple"
                ? "Números correctos separados por comas (ej. 1,3)"
                : "Número de opción correcta (desde 1)"
            }
          />
          {current && <p>Vuelve a indicar la clave al guardar una revisión.</p>}
        </>
      )}
      <FormError
        error={error || (action.error ? statusText(action.error) : "")}
      />
      <Button disabled={action.isPending}>
        {current ? "Guardar nueva revisión" : "Guardar pregunta"}
      </Button>
      <Button type="button" variant="outline" onClick={close}>
        Cancelar
      </Button>
    </form>
  );
}
export function Bank({
  version: v,
  editable,
}: {
  version: Version;
  editable: boolean;
}) {
  const { scope } = usePurchasingScope();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<Question | null | "new">(null);
  const q = useQuery({
    queryKey: [...scope, "lms", "questions", v.id],
    enabled: open,
    queryFn: ({ signal }) =>
      api(`/v1/lms/course-versions/${v.id}/questions`, {
        schema: bank,
        signal,
      }),
  });
  return (
    <div className={panel}>
      <button
        type="button"
        className="cursor-pointer text-left font-semibold underline"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Banco de preguntas
      </button>
      {open && (
        <>
          <p>
            {v.maxAttempts} intentos por evaluación · {v.minutes} min por
            intento
          </p>
          {q.error && <FormError error={statusText(q.error)} />}
          {q.data?.length === 0 && (
            <p>
              Sin preguntas adicionales. La consigna teórica se evaluará como
              pregunta abierta.
            </p>
          )}
          {q.data?.map((question, i) => (
            <div className="border-t pt-3" key={question.id}>
              <p>
                {question.topic} · {names[question.kind]} · Revisión{" "}
                {question.version}
              </p>
              <strong>
                {i + 1}. {question.prompt}
              </strong>
              <ol className="list-decimal pl-5">
                {question.options.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ol>
              {editable && (
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => setCurrent(question)}
                >
                  Editar pregunta {i + 1}
                </Button>
              )}
            </div>
          ))}
          {editable &&
            (current ? (
              <QuestionForm
                key={current === "new" ? "new" : current.id}
                current={current === "new" ? undefined : current}
                version={v.id}
                close={() => setCurrent(null)}
              />
            ) : (
              <Button type="button" onClick={() => setCurrent("new")}>
                Añadir pregunta
              </Button>
            ))}
        </>
      )}
    </div>
  );
}
function Deadline({
  deadline,
  check,
}: {
  deadline: string;
  check: () => void;
}) {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(
      () => setElapsed(true),
      Math.max(0, Date.parse(deadline) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [deadline]);
  return (
    <div>
      <p>Entrega antes de {new Date(deadline).toLocaleString("es-VE")}</p>
      {elapsed && (
        <Button type="button" variant="outline" onClick={check}>
          Comprobar vencimiento y cerrar intento
        </Button>
      )}
    </div>
  );
}
function Assessment({
  exam,
  enrollmentId,
  enabled,
}: {
  exam: Exam;
  enrollmentId: string;
  enabled: boolean;
}) {
  const action = useAction();
  const last = exam.attempts.at(-1);
  const active = last?.status === "en_curso";
  const begin = () =>
    action.mutate({
      path: "assessments/" + exam.id + "/attempts",
      body: { enrollmentId },
    });
  return (
    <section className={panel}>
      <h3 className="font-semibold">
        {exam.kind === "teorica" ? "Teoría" : "Práctica"} · {exam.title}
      </h3>
      <p>
        {exam.attempts.length} de {exam.max} intentos usados · {exam.minutes}{" "}
        min por intento
      </p>
      {exam.rubric && (
        <p className="whitespace-pre-wrap">
          Criterios de evaluación{"\n"}
          {exam.rubric}
        </p>
      )}
      {exam.attempts.map((t) => (
        <div key={t.id}>
          <p>
            Intento {t.number} ·{" "}
            {t.status === "enviado"
              ? "Pendiente de calificación"
              : t.status === "calificado"
                ? (t.passed ? "Aprobado" : "No aprobado") +
                  " · " +
                  t.score +
                  "/100"
                : t.status === "anulado"
                  ? "Anulado"
                  : "En curso"}
          </p>
          {t.feedback && <p>{t.feedback}</p>}
        </div>
      ))}
      {active && last ? (
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const answers = last.questions.map((q, i) =>
              q.kind === "abierta"
                ? f.get(String(i))
                : f.getAll(String(i)).map(Number),
            );
            action.mutate({
              path: "attempts/" + last.id + "/submit",
              body: { enrollmentId, answers },
            });
          }}
        >
          <Deadline
            key={last.id}
            deadline={last.deadline}
            check={() =>
              action.mutate({
                path: "attempts/" + last.id + "/submit",
                body: { enrollmentId, answers: [] },
              })
            }
          />
          {last.questions.map((q, i) => (
            <fieldset className="grid gap-2" key={i}>
              <legend className="mb-2 font-medium">
                {i + 1}. {q.prompt}
              </legend>
              {q.kind === "abierta" ? (
                <textarea
                  className={inputStyle}
                  aria-label={"Respuesta " + (i + 1)}
                  name={String(i)}
                  required
                />
              ) : (
                q.options.map((o, n) => (
                  <label key={n}>
                    <input
                      name={String(i)}
                      value={n}
                      required={q.kind !== "multiple"}
                      type={q.kind === "multiple" ? "checkbox" : "radio"}
                    />{" "}
                    {o}
                  </label>
                ))
              )}
            </fieldset>
          ))}
          <Button disabled={action.isPending}>Enviar respuestas</Button>
        </form>
      ) : (
        enabled &&
        !last?.passed &&
        last?.status !== "enviado" &&
        exam.attempts.length < exam.max && (
          <Button disabled={action.isPending} onClick={begin}>
            Iniciar {exam.kind === "teorica" ? "teoría" : "práctica"}
          </Button>
        )
      )}
      {action.error && <FormError error={statusText(action.error)} />}
    </section>
  );
}
export function StudentExams({ course }: { course: StudyCourse }) {
  const { scope } = usePurchasingScope();
  const id = course.enrollmentId;
  const q = useQuery({
    queryKey: [...scope, "lms", "exams", id],
    queryFn: ({ signal }) =>
      api(`/v1/lms/enrollments/${id}/assessments`, { schema: exams, signal }),
  });
  const theory = q.data
    ?.find((a) => a.kind === "teorica")
    ?.attempts.some((t) => t.passed);
  return (
    <div className="grid gap-3">
      {course.status !== "activa" && (
        <strong>
          {course.status === "completada"
            ? "Curso aprobado"
            : "Curso no aprobado"}
        </strong>
      )}
      {q.error && <FormError error={statusText(q.error)} />}
      {q.data?.map((a) => (
        <Assessment
          key={a.id}
          exam={a}
          enrollmentId={id}
          enabled={course.ready && (a.kind === "teorica" || !!theory)}
        />
      ))}
      {course.practical && !theory && course.ready && (
        <p>Aprueba la teoría para iniciar la práctica.</p>
      )}
    </div>
  );
}
export function Grading() {
  const { scope, profile } = usePurchasingScope();
  const allowed = profile.permissions.includes("lms.attempt.grade");
  const q = useQuery({
    queryKey: [...scope, "lms", "grading"],
    enabled: allowed,
    queryFn: ({ signal }) =>
      api("/v1/lms/grading", { schema: grading, signal }),
  });
  const action = useAction();
  if (!allowed) return null;
  return (
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Calificaciones pendientes</h2>
        <Button
          type="button"
          variant="outline"
          onClick={() => void q.refetch()}
        >
          Actualizar entregas
        </Button>
      </div>
      {q.error && <FormError error={statusText(q.error)} />}
      {!q.data?.pending.length && <p>No hay entregas pendientes.</p>}
      {q.data?.pending.map((t) => (
        <form
          className={panel}
          key={t.id}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            action.mutate({
              path: "attempts/" + t.id + "/grade",
              body: {
                marks: f.getAll("marks").map(Number),
                feedback: f.get("feedback"),
                evidenceVersionId: f.get("evidence") || undefined,
              },
            });
          }}
        >
          <strong>
            {t.course} · {t.cohort} · {t.student}
          </strong>
          <p>{t.title}</p>
          {t.questions.map(
            (question, i) =>
              question.kind === "abierta" && (
                <div key={i}>
                  <p>{question.prompt}</p>
                  <blockquote className="my-2 whitespace-pre-wrap border-l-2 pl-3">
                    {t.answers[i]}
                  </blockquote>
                  {!t.rubric && (
                    <Field
                      type="number"
                      name="marks"
                      required
                      min="0"
                      max="100"
                      step="0.01"
                      label={"Nota de respuesta " + (i + 1) + " (0 a 100)"}
                    />
                  )}
                </div>
              ),
          )}
          {t.rubric && (
            <>
              {t.rubric
                .split(/\r?\n/)
                .filter((s) => s.trim())
                .map((criterion, i) => (
                  <Field
                    key={i}
                    label={criterion + " (0 a 100)"}
                    name="marks"
                    type="number"
                    required
                    min="0"
                    max="100"
                    step="0.01"
                  />
                ))}
              <label>
                Evidencia aprobada de práctica
                <select
                  className={inputStyle}
                  name="evidence"
                  required
                  defaultValue=""
                >
                  <option value="" disabled>
                    Selecciona AGD-LMS-DOC-INF-013
                  </option>
                  {q.data?.evidence.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <Field name="feedback" label="Comentarios para el alumno" required />
          <Button disabled={action.isPending}>Registrar calificación</Button>
        </form>
      ))}
      {action.error && <FormError error={statusText(action.error)} />}
    </section>
  );
}
