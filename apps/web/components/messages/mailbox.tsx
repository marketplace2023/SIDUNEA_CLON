"use client";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  actionTypes,
  messageDetail,
  messagePage,
  messageTypes,
  saved,
  type Message,
  type MessageDetail,
} from "@repo/contracts/ops/messages";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
} from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { ModuleTitle } from "@/components/shell/module-title";
import { api } from "@/lib/api/client";
import { saveFile } from "@/lib/files";
import { Content, moment } from "./content";

const standards = { edifact: "EDIFACT", x12: "X12 4010", xml: "XML" };
const statuses: Record<Message["status"], [string, string]> = {
  entregado: ["Sin contestar", "bg-amber-100 text-amber-950"],
  aceptado: ["Aceptado", "bg-emerald-100 text-emerald-950"],
  rechazado: ["Rechazado", "bg-red-100 text-red-950"],
  sustituido: ["Sustituido", "bg-muted"],
};
const boxes = { recibidos: "Recibidos", enviados: "Enviados" } as const;
type Box = keyof typeof boxes;

function Status({ value }: { value: Message["status"] }) {
  const [text, tone] = statuses[value];
  return (
    <span
      className={
        "rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap " +
        tone
      }
    >
      {text}
    </span>
  );
}
export function Answer({
  item,
  done,
}: {
  item: { id: string; type: string };
  done: () => unknown;
}) {
  const [reason, setReason] = useState("");
  const answer = useMutation({
    mutationFn: (accept: boolean) =>
      api(`/v1/messages/${item.id}/answer`, {
        method: "POST",
        schema: saved,
        body: { accept, ...(!accept && { reason: reason.trim() }) },
      }),
    onSuccess: done,
  });
  return (
    <div className="grid gap-3">
      {!actionTypes.includes(item.type) && (
        <Button
          className="justify-self-start"
          disabled={answer.isPending}
          onClick={() => answer.mutate(true)}
        >
          Dar conformidad
        </Button>
      )}
      <details>
        <summary className="cursor-pointer text-sm font-medium">
          Rechazar
        </summary>
        <div className="mt-3 grid gap-3">
          <Field
            label="Motivo del rechazo"
            value={reason}
            minLength={5}
            onChange={(event) => setReason(event.target.value)}
          />
          <Button
            variant="outline"
            className="justify-self-start"
            disabled={answer.isPending || reason.trim().length < 5}
            onClick={() => answer.mutate(false)}
          >
            Confirmar rechazo
          </Button>
        </div>
      </details>
      <FormError error={answer.error ? statusText(answer.error) : ""} />
    </div>
  );
}
function File({ item }: { item: MessageDetail }) {
  const name = `${item.type}-${item.reference.slice(-14)}`;
  return (
    <details className="border-t pt-4">
      <summary className="cursor-pointer text-sm font-medium">
        Archivo y acuse técnico
      </summary>
      <div className="mt-3 grid gap-3">
        <pre className="max-h-72 overflow-auto rounded-lg bg-muted p-3 text-xs break-all whitespace-pre-wrap">
          {item.body}
        </pre>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              saveFile(
                `${name}.${item.standard === "xml" ? "xml" : "edi"}`,
                item.body,
              )
            }
          >
            Descargar mensaje
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => saveFile(`${name}-acuse.edi`, item.receipt)}
          >
            Descargar acuse {item.standard === "x12" ? "997" : "CONTRL"}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          El acuse técnico dice que el archivo llegó y se pudo leer. La
          conformidad del receptor es el estado de arriba.
        </p>
      </div>
    </details>
  );
}
function Detail({ id, done }: { id: string; done: () => unknown }) {
  const { scope } = usePurchasingScope();
  const query = useQuery({
    queryKey: [...scope, "messages", "detail", id],
    queryFn: ({ signal }) =>
      api(`/v1/messages/${id}`, { schema: messageDetail, signal }),
  });
  const item = query.data;
  if (!item)
    return query.error ? (
      <FormError error={statusText(query.error)} />
    ) : (
      <p role="status">Abriendo mensaje…</p>
    );
  return (
    <article
      className="grid min-w-0 content-start gap-4 rounded-xl border bg-card p-5"
      aria-label={item.title}
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">
            {messageTypes[item.type]} · {standards[item.standard]} {item.type}
          </p>
          <h2 className="text-lg font-semibold break-words">{item.title}</h2>
          <p className="text-sm text-muted-foreground">
            {item.mine ? "Para" : "De"} {item.partner} · {moment(item.sentAt)}
            {item.replaces && " · sustituye al anterior"}
          </p>
        </div>
        <Status value={item.status} />
      </header>
      {item.reason && (
        <p className="rounded-lg border p-3 text-sm">Motivo: {item.reason}</p>
      )}
      <Content data={item.data} />
      {!item.mine && item.status === "entregado" && (
        <section aria-label="Respuesta" className="grid gap-3 border-t pt-4">
          {actionTypes.includes(item.type) && (
            <p className="text-sm">
              Se acepta en{" "}
              <Link
                className="underline underline-offset-4"
                href={
                  item.type === "CALINF" ? "/app/tos/plan" : "/app/tos/patio"
                }
              >
                {item.type === "CALINF" ? "Plan de terminal" : "Estiba y patio"}
              </Link>
              , porque crea la escala o la estiba.
            </p>
          )}
          <Answer item={item} done={done} />
        </section>
      )}
      <File item={item} />
    </article>
  );
}
export function Mailbox() {
  const { scope } = usePurchasingScope();
  const client = useQueryClient();
  const [box, setBox] = useState<Box>("recibidos");
  const [type, setType] = useState("");
  const [cursor, setCursor] = useState<string>();
  const [selection, setSelection] = useState<string>();
  const key = [...scope, "messages"];
  const query = useQuery({
    queryKey: [...key, box, type, cursor],
    staleTime: 0,
    refetchInterval: 60_000,
    queryFn: ({ signal }) =>
      api(
        `/v1/messages?${new URLSearchParams({
          box,
          ...(type && { type }),
          ...(cursor && { cursor }),
        }).toString()}`,
        { schema: messagePage, signal },
      ),
  });
  const items = query.data?.items ?? [];
  const next = query.data?.nextCursor;
  const current = items.find((item) => item.id === selection) ?? items[0];
  const move = (to?: string) => {
    setCursor(to);
    setSelection(undefined);
  };
  return (
    <section className="grid gap-5">
      <header className="grid gap-1">
        <ModuleTitle>Mensajes</ModuleTitle>
        <p className="text-sm text-muted-foreground">
          Lo que las empresas se avisan por su operación, en los formatos que
          usan los puertos y los almacenes. Se entregan dentro del sistema.
        </p>
      </header>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <nav aria-label="Bandeja" className="flex gap-2">
          {(Object.keys(boxes) as Box[]).map((name) => (
            <Button
              key={name}
              variant={name === box ? "default" : "outline"}
              aria-pressed={name === box}
              onClick={() => {
                setBox(name);
                move();
              }}
            >
              {boxes[name]}
            </Button>
          ))}
        </nav>
        <label className="grid gap-1 text-sm font-medium">
          Tipo de mensaje
          <select
            className={inputStyle}
            value={type}
            onChange={(event) => {
              setType(event.target.value);
              move();
            }}
          >
            <option value="">Todos</option>
            {Object.entries(messageTypes).map(([code, title]) => (
              <option key={code} value={code}>
                {title} ({code})
              </option>
            ))}
          </select>
        </label>
      </div>
      <FormError error={query.error ? statusText(query.error) : ""} />
      {query.isPending && <p role="status">Consultando mensajes…</p>}
      {query.data && !items.length && (
        <p className="rounded-xl border border-dashed p-5 text-sm">
          {box === "recibidos"
            ? "No hay mensajes recibidos."
            : "No hay mensajes enviados."}
        </p>
      )}
      {current && (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(250px,1fr)_minmax(0,2fr)]">
          <section
            aria-label="Lista de mensajes"
            className="grid gap-2 max-lg:max-h-80 max-lg:overflow-y-auto max-lg:rounded-xl max-lg:border max-lg:p-2"
          >
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={item.id === current.id}
                onClick={() => setSelection(item.id)}
                className="grid gap-1 rounded-lg border bg-card p-3 text-left text-sm aria-pressed:border-foreground"
              >
                <span className="flex items-start justify-between gap-2">
                  <strong className="min-w-0 break-words">{item.title}</strong>
                  <Status value={item.status} />
                </span>
                <span className="text-muted-foreground">
                  {item.type} · {item.partner} · {moment(item.sentAt)}
                </span>
              </button>
            ))}
            <div className="flex gap-2 empty:hidden">
              {cursor && (
                <Button variant="outline" size="sm" onClick={() => move()}>
                  Más recientes
                </Button>
              )}
              {next && (
                <Button variant="outline" size="sm" onClick={() => move(next)}>
                  Más antiguos
                </Button>
              )}
            </div>
          </section>
          <Detail
            key={current.id}
            id={current.id}
            done={() => client.invalidateQueries({ queryKey: key })}
          />
        </div>
      )}
    </section>
  );
}
