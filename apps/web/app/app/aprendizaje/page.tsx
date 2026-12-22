"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { Certificates } from "@/components/lms/certificates";
import { StudentExams } from "@/components/lms/exams";
import Link from "next/link";
import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  learning,
  progressResult,
  type StudyCourse,
} from "@repo/contracts/lms/courses";
import { Button } from "@repo/ui/components/button";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { statusText } from "@/components/forms/fields";
import { api } from "@/lib/api/client";

type Lesson = StudyCourse["lessons"][number];
function Reader({
  lesson,
  enrollmentId,
  editable,
  refresh,
}: {
  lesson: Lesson;
  enrollmentId: string;
  editable: boolean;
  refresh: () => Promise<unknown>;
}) {
  const seconds = useRef(lesson.seconds);
  const [saved, setSaved] = useState(lesson.seconds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const video = lesson.kind === "video";
  const write = useCallback(
    async (completed: boolean) => {
      try {
        const result = await api(
          `/v1/lms/enrollments/${enrollmentId}/progress`,
          {
            method: "PUT",
            schema: progressResult,
            body: { lessonId: lesson.id, seconds: seconds.current, completed },
          },
        );
        setError("");
        setSaved((old) => Math.max(old, result.seconds));
        if (result.completed) await refresh();
      } catch (e) {
        setError(statusText(e));
      }
    },
    [lesson.id, enrollmentId, refresh],
  );
  useEffect(() => {
    if (!editable || lesson.completed) return;
    let ticks = 0;
    const interval = setInterval(() => {
      if (document.hidden) return;
      if (!video)
        seconds.current = Math.min(seconds.current + 1, lesson.minutes * 60);
      ticks++;
      if (ticks === 1 || ticks % 15 === 0) void write(false);
    }, 1000);
    const flush = () => {
      if (document.hidden) void write(false);
    };
    document.addEventListener("visibilitychange", flush);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", flush);
      if (ticks > 0) void write(false);
    };
  }, [editable, lesson.completed, lesson.minutes, video, write]);
  async function submit(completed: boolean) {
    setBusy(true);
    try {
      await write(completed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-3 rounded-lg bg-muted/40 p-4">
      {video && (
        <video
          className="w-full rounded-lg"
          controls
          preload="metadata"
          src={lesson.body}
          aria-label={lesson.title}
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime = seconds.current;
          }}
          onTimeUpdate={(e) => {
            seconds.current = Math.min(
              lesson.minutes * 60,
              Math.floor(e.currentTarget.currentTime),
            );
          }}
          onPause={() => {
            if (editable && !lesson.completed) void write(false);
          }}
        />
      )}
      {video || lesson.kind === "documento" ? (
        <a
          className="underline"
          href={lesson.body}
          rel="noreferrer"
          target="_blank"
        >
          Abrir {lesson.kind} en otra pestaña
        </a>
      ) : (
        <div className="whitespace-pre-wrap">{lesson.body}</div>
      )}
      {lesson.rights && <small>{lesson.rights}</small>}
      {editable && !lesson.completed && (
        <>
          <p className="text-sm text-muted-foreground" role="status">
            Avance guardado · {Math.floor(saved / 60)} min {saved % 60} s
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void submit(false)}
            >
              Guardar avance
            </Button>
            <Button disabled={busy} onClick={() => void submit(true)}>
              Completar lección
            </Button>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
function Course({
  course: c,
  refresh,
}: {
  course: StudyCourse;
  refresh: () => Promise<unknown>;
}) {
  const [current, setCurrent] = useState<string | null>(c.resume);
  const done = c.lessons.filter((l) => l.completed).length;
  const pending = c.status === "solicitada";
  return (
    <section className="grid min-w-0 gap-3 rounded-xl border bg-card p-5 wrap-anywhere">
      <p className="text-sm text-muted-foreground">
        Cohorte {c.cohort} · Versión {c.version} · {c.hours} h
      </p>
      <h2 className="text-xl font-medium">{c.title}</h2>
      <p>{c.objectives}</p>
      {pending ? (
        <p role="status">
          Plaza reservada. La academia debe activar tu matrícula.
        </p>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <progress
              className="h-2 flex-1 accent-primary"
              max={c.lessons.length}
              value={done}
              aria-label="Avance del curso"
            />
            <span className="text-sm tabular-nums">
              {done} de {c.lessons.length} lecciones
            </span>
          </div>
          {c.ready && (
            <p className="rounded-lg bg-muted p-3 font-medium" role="status">
              Contenido completo · Evaluación habilitada
            </p>
          )}
          {(c.ready ||
            c.status === "completada" ||
            c.status === "no_aprobada") && <StudentExams course={c} />}
          {c.lessons.map((l, i) => (
            <div key={l.id} className="border-t pt-3">
              <button
                type="button"
                className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 py-2 text-left font-medium hover:underline"
                aria-expanded={current === l.id}
                onClick={() => setCurrent(current === l.id ? null : l.id)}
              >
                <span>
                  {i + 1}. {l.title} · {l.minutes} min
                </span>
                <span className="text-sm text-muted-foreground">
                  {l.completed
                    ? "Completada"
                    : current === l.id
                      ? "Cerrar"
                      : l.seconds
                        ? "Retomar"
                        : "Abrir"}
                </span>
              </button>
              {current === l.id && (
                <Reader
                  lesson={l}
                  enrollmentId={c.enrollmentId}
                  editable={c.status === "activa"}
                  refresh={refresh}
                />
              )}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
export default function Page() {
  const { scope } = usePurchasingScope();
  const q = useQuery({
    queryKey: [...scope, "lms", "learning"],
    staleTime: 0,
    queryFn: ({ signal }) =>
      api("/v1/lms/learning", { signal, schema: learning }),
  });
  return (
    <div className="grid gap-5">
      <ModuleTitle>Mi aprendizaje</ModuleTitle>
      <div className="flex flex-wrap justify-between gap-3">
        <Link className="underline" href="/cursos">
          Explorar cursos
        </Link>
        <Button variant="outline" onClick={() => void q.refetch()}>
          Actualizar matrículas
        </Button>
      </div>
      <Certificates
        pending={
          q.data
            ?.filter((c) => c.status === "completada")
            .map((c) => c.enrollmentId) ?? []
        }
      />
      {q.isPending && <p>Cargando matrículas…</p>}
      {q.error && <p role="alert">{statusText(q.error)}</p>}
      {q.data?.length === 0 && <p>Aún no tienes cursos asignados.</p>}
      {q.data?.map((c) => (
        <Course key={c.enrollmentId} course={c} refresh={q.refetch} />
      ))}
    </div>
  );
}
