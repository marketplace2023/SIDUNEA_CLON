"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { catalog } from "@repo/contracts/lms/courses";
import { api } from "@/lib/api/client";
import { Field, statusText } from "@/components/forms/fields";
export function Catalog({ slug }: { slug?: string }) {
  const [filter, setFilter] = useState("");
  const q = useQuery({
    queryKey: ["public-courses"],
    staleTime: 0,
    queryFn: ({ signal }) =>
      api("/v1/lms/courses", { signal, schema: catalog }),
  });
  const rows = q.data?.filter((c) =>
    slug
      ? c.slug === slug
      : [c.title, c.category, c.modality, c.academy]
          .join(" ")
          .toLowerCase()
          .includes(filter.trim().toLowerCase()),
  );
  return (
    <main className="mx-auto grid max-w-6xl gap-6 px-5 py-10">
      {slug ? (
        <Link href="/cursos" className="underline">
          Volver a cursos
        </Link>
      ) : (
        <>
          <h1 className="text-3xl font-semibold tracking-tight">
            Formación portuaria
          </h1>
          <Field
            type="search"
            label="Buscar curso, modalidad o academia"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </>
      )}
      {q.isPending && <p>Cargando catálogo…</p>}
      {q.error && <p role="alert">{statusText(q.error)}</p>}
      {rows?.length === 0 && (
        <p>
          {slug
            ? "Este curso no está publicado."
            : "No hay cursos publicados con estos criterios."}
        </p>
      )}
      <div className={slug ? "" : "grid gap-5 md:grid-cols-2"}>
        {rows?.map((c) => (
          <article
            key={c.id}
            className="grid min-w-0 content-start gap-4 rounded-xl border p-6 wrap-anywhere"
          >
            <p className="text-sm text-muted-foreground">
              {c.academy} · {c.category}
            </p>
            {slug ? (
              <h1 className="text-3xl font-semibold">{c.title}</h1>
            ) : (
              <Link
                className="text-xl font-semibold hover:underline"
                href={"/cursos/" + c.slug}
              >
                {c.title}
              </Link>
            )}
            <p>
              {c.modality} · {c.hours} h · {c.instructor}
            </p>
            <p className="whitespace-pre-wrap">{c.objectives}</p>
            {slug ? (
              <>
                <p>Requisitos · {c.requirements || "Ninguno"}</p>
                <h2 className="text-lg font-semibold">
                  Programa · versión {c.version}
                </h2>
                <ol className="list-decimal pl-5">
                  {c.program.map((l, i) => (
                    <li key={i}>
                      {l.title} · {l.kind} · {l.minutes} min
                    </li>
                  ))}
                </ol>
                <p>
                  Nota mínima de {c.passScore}/100 · Evaluación{" "}
                  {c.practical ? "teórica y práctica" : "teórica"}
                </p>
                <h2 className="text-lg font-semibold">Fechas y cupos</h2>
                {!c.groups.length && <p>Sin fechas disponibles.</p>}
                {c.groups.map((g) => (
                  <p key={g.id}>
                    {g.code} · {g.start} a {g.end} · {g.capacity - g.enrolled}{" "}
                    cupos disponibles
                    {g.listing && g.capacity > g.enrolled && (
                      <Link
                        className="mt-1 block underline"
                        href={"/servicios/" + g.listing}
                      >
                        Comprar mi plaza en {g.code}
                      </Link>
                    )}
                  </p>
                ))}
                <p>
                  La compra reserva una plaza para quien confirma el pedido. La
                  academia activa la matrícula. Para inscribirte por convenio,
                  indica a la academia el código {c.code} y la cohorte.
                </p>
              </>
            ) : (
              <Link href={"/cursos/" + c.slug} className="underline">
                Ver programa y fechas
              </Link>
            )}
          </article>
        ))}
      </div>
    </main>
  );
}
