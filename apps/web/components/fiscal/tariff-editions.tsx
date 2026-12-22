"use client";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  editionInput,
  editionList,
  maxLines,
  readTariffFile,
  saved,
} from "@repo/contracts/fiscal/tariff";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText } from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";
import { day } from "@/components/customs/format";
import { readText, saveFile } from "@/lib/files";

const example = [
  "codigo;descripcion;unidad;tarifa",
  "0101;Título de la partida;;",
  "0101.21;Título de la subpartida;;5",
  "0101.21.00.00;Descripción del código;u;",
].join("\r\n");
const root = "/v1/fiscal/tariff-editions" as const;
const post = (path: string, body: object = {}) =>
  api(`${root}${path}`, { method: "POST", schema: saved, body });

export function TariffEditions({
  draft,
  approve,
}: {
  draft: boolean;
  approve: boolean;
}) {
  const { scope } = usePurchasingScope();
  const client = useQueryClient();
  const key = [...scope, "tariff-editions"];
  const [problems, setProblems] = useState<string[]>([]);
  const [progress, setProgress] = useState("");
  const query = useQuery({
    queryKey: key,
    staleTime: 0,
    queryFn: ({ signal }) => api(root, { schema: editionList, signal }),
  });
  const refresh = () => client.invalidateQueries({ queryKey: key });
  const load = useMutation({
    mutationFn: async (form: HTMLFormElement) => {
      const { file, ...fields } = Object.fromEntries(
        [...new FormData(form)].filter(([, entry]) => entry !== ""),
      );
      const { lines, errors } = readTariffFile(await readText(file as File));
      if (!errors.length && !lines.length)
        errors.push("El archivo no tiene partidas.");
      setProblems(errors.slice(0, 20));
      if (errors.length) return;
      const { id } = await post("", editionInput.parse(fields));
      for (let start = 0; start < lines.length; start += maxLines) {
        setProgress(
          `Cargadas ${start.toLocaleString("es-VE")} de ${lines.length.toLocaleString("es-VE")} partidas…`,
        );
        await post(`/${id}/lines`, {
          lines: lines.slice(start, start + maxLines),
        });
      }
      form.reset();
    },
    onSettled: () => {
      setProgress("");
      return refresh();
    },
  });
  const act = useMutation({
    mutationFn: ({ id, remove }: { id: string; remove: boolean }) =>
      remove
        ? api(`${root}/${id}`, { method: "DELETE", schema: saved })
        : post(`/${id}/publish`),
    onSettled: refresh,
  });
  const error = load.error ?? act.error ?? query.error;
  return (
    <section
      aria-label="Arancel de aduanas"
      className="grid min-w-0 content-start gap-4 rounded-xl border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Arancel de aduanas</h2>
        <Link className="text-sm underline underline-offset-4" href="/arancel">
          Consultar el vigente
        </Link>
      </div>
      <p className="text-sm text-muted-foreground">
        Una persona carga la edición y otra la publica. Desde su fecha calcula
        los tributos, y ya nadie puede cambiarla.
      </p>
      {draft && (
        <details>
          <summary className="cursor-pointer font-medium">
            Cargar una edición
          </summary>
          <form
            aria-label="Cargar una edición"
            className="mt-3 grid items-end gap-3 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              load.mutate(event.currentTarget);
            }}
          >
            <Field name="name" label="Nombre" minLength={3} required />
            <Field name="source" label="Fuente legal" minLength={5} required />
            <Field name="from" label="Vigente desde" type="date" required />
            <Field name="until" label="Vigente hasta" type="date" />
            <Field
              name="file"
              label="Archivo CSV"
              type="file"
              accept=".csv,.txt,text/csv"
              required
            />
            <Button
              type="button"
              variant="outline"
              className="justify-self-start"
              onClick={() =>
                // La marca inicial hace que Excel lea bien las tildes.
                saveFile("arancel-ejemplo.csv", "\uFEFF" + example)
              }
            >
              Descargar ejemplo
            </Button>
            <p className="text-sm text-muted-foreground sm:col-span-2">
              Columnas: código, descripción, unidad y tarifa en porcentaje. Un
              código sin tarifa toma la de su nivel superior.
            </p>
            <Button className="justify-self-start" disabled={load.isPending}>
              Cargar borrador
            </Button>
          </form>
        </details>
      )}
      {progress && <p role="status">{progress}</p>}
      {!!problems.length && (
        <div
          role="alert"
          className="grid gap-1 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          <strong>El archivo no se cargó. Corrige lo siguiente:</strong>
          {problems.map((text) => (
            <span key={text}>{text}</span>
          ))}
        </div>
      )}
      <FormError error={error ? statusText(error) : ""} />
      {query.data && !query.data.editions.length && (
        <p className="text-sm">
          Sin ediciones. Una importación no se puede liquidar hasta publicar
          una.
        </p>
      )}
      {query.data?.editions.map((item) => (
        <article
          key={item.id}
          aria-label={item.name}
          className="grid gap-2 border-t pt-3 text-sm"
        >
          <strong>{item.name}</strong>
          <p>
            {item.lines.toLocaleString("es-VE")} partidas · {item.status} ·
            desde el {day(item.from)}
            {item.until && " hasta el " + day(item.until)}
          </p>
          <p>{item.source}</p>
          {item.status === "borrador" && (
            <div className="flex flex-wrap items-center gap-2">
              {approve && !item.mine && (
                <Button
                  size="sm"
                  disabled={act.isPending}
                  onClick={() => act.mutate({ id: item.id, remove: false })}
                >
                  Publicar arancel
                </Button>
              )}
              {draft && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={act.isPending}
                  onClick={() => act.mutate({ id: item.id, remove: true })}
                >
                  Descartar borrador
                </Button>
              )}
              {item.mine && <span>Falta que otra persona lo publique.</span>}
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
