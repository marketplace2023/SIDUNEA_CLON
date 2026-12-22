"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { pageOf } from "@repo/contracts/common/page";
import {
  agent,
  ticket,
  ticketDetail,
  ticketDraft,
  ticketReply,
  ticketUpdate,
} from "@repo/contracts/ops/support";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import { api } from "@/lib/api/client";
import {
  categories,
  localTime,
  Pagination,
  priorities,
  QueryFeedback,
  Select,
  TextArea,
  ticketStates,
  useSupportScope,
} from "./support-ui";

type Ticket = z.output<typeof ticketDetail>;

function NewTicket({ onOpen }: { onOpen: (item: Ticket) => Promise<void> }) {
  const open = useMutation({
    mutationFn: (form: FormData) =>
      api("/v1/support/tickets", {
        method: "POST",
        schema: ticketDetail,
        body: ticketDraft.parse({
          subject: value(form, "subject"),
          category: value(form, "category"),
          priority: value(form, "priority"),
          body: value(form, "body"),
        }),
      }),
    onSuccess: onOpen,
  });
  return (
    <form
      className="grid gap-4 rounded-xl border bg-card p-5"
      onSubmit={(event) => {
        event.preventDefault();
        open.mutate(new FormData(event.currentTarget));
      }}
    >
      <h2 className="text-lg font-semibold">Abrir un ticket</h2>
      <Field
        name="subject"
        label="Asunto"
        required
        minLength={3}
        maxLength={150}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Categoría" name="category" options={categories} />
        <Select
          label="Prioridad"
          name="priority"
          defaultValue="P3"
          options={priorities}
        />
      </div>
      <TextArea
        label="Describe tu consulta"
        name="body"
        required
        minLength={3}
        maxLength={6000}
        rows={5}
      />
      <FormError error={open.error ? statusText(open.error) : ""} />
      <Button
        type="submit"
        className="justify-self-start"
        disabled={open.isPending}
      >
        Crear ticket
      </Button>
    </form>
  );
}

function FirstResponse({ item }: { item: Ticket }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const due = new Date(item.firstResponseDue).getTime();
  const answered = item.firstResponseAt !== null;
  const late =
    (item.firstResponseAt ? new Date(item.firstResponseAt).getTime() : now) >
    due;
  const remaining = Math.max(0, Math.ceil((due - now) / 60000));
  const hours = Math.floor(remaining / 60);
  const minutes = remaining % 60;
  return (
    <dl className="grid gap-3 rounded-lg bg-muted/60 p-4 text-sm sm:grid-cols-2">
      <div>
        <dt className="text-muted-foreground">Primera respuesta prevista</dt>
        <dd>
          <time dateTime={item.firstResponseDue}>
            {localTime(item.firstResponseDue)}
          </time>{" "}
          · Caracas
        </dd>
      </div>
      <div>
        <dt className="text-muted-foreground">
          {answered ? "Primera respuesta" : "Plazo de atención"}
        </dt>
        <dd className={late ? "text-destructive" : undefined}>
          {item.firstResponseAt ? (
            <>
              <time dateTime={item.firstResponseAt}>
                {localTime(item.firstResponseAt)}
              </time>{" "}
              · {late ? "Fuera del plazo" : "En plazo"}
            </>
          ) : late ? (
            "Vencido"
          ) : (
            `${hours ? hours + " h " : ""}${minutes} min hasta el vencimiento`
          )}
        </dd>
      </div>
    </dl>
  );
}

function ManageTicket({
  item,
  onSave,
}: {
  item: Ticket;
  onSave: (item: Ticket) => Promise<void>;
}) {
  const { scope } = useSupportScope();
  const [state, setState] = useState(item.status);
  const terminal = state === "resuelto" || state === "cerrado";
  const agents = useQuery({
    queryKey: [...scope, "support-agents"],
    queryFn: ({ signal }) =>
      api("/v1/platform/support/agents", { schema: z.array(agent), signal }),
  });
  const save = useMutation({
    mutationFn: (form: FormData) => {
      const assigneeId = value(form, "assigneeId") || null;
      const status = state === item.status ? undefined : state;
      const resolution = value(form, "resolution").trim();
      const body = {
        ...(assigneeId !== item.assigneeId ? { assigneeId } : {}),
        ...(value(form, "priority") !== item.priority
          ? { priority: value(form, "priority") }
          : {}),
        ...(status ? { status } : {}),
        ...(terminal && resolution !== item.resolution ? { resolution } : {}),
      };
      if (!Object.keys(body).length) return Promise.resolve(item);
      return api(`/v1/support/tickets/${item.id}`, {
        method: "PATCH",
        ifMatch: item.rowVersion,
        schema: ticketDetail,
        body: ticketUpdate.parse(body),
      });
    },
    onSuccess: onSave,
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(new FormData(event.currentTarget));
  }
  return (
    <form onSubmit={submit} className="grid gap-3 rounded-lg border p-4">
      <h3 className="font-semibold">Gestionar ticket</h3>
      <fieldset
        className="grid gap-3 sm:grid-cols-3"
        disabled={save.isPending || !agents.data}
      >
        <Select
          name="assigneeId"
          label="Agente asignado"
          defaultValue={item.assigneeId ?? ""}
          options={Object.fromEntries(
            (agents.data ?? []).map((person) => [person.id, person.name]),
          )}
          key={agents.data?.length ?? -1}
        >
          <option value="">Sin asignar</option>
          {item.assigneeId &&
            !agents.data?.some((person) => person.id === item.assigneeId) && (
              <option value={item.assigneeId}>Agente anterior</option>
            )}
        </Select>
        <Select
          name="priority"
          label="Prioridad del ticket"
          options={priorities}
          defaultValue={item.priority}
        />
        <Select
          label="Estado del ticket"
          value={state}
          options={ticketStates}
          onChange={(event) => setState(event.target.value as Ticket["status"])}
        />
        {terminal && (
          <div className="sm:col-span-3">
            <TextArea
              label="Resolución visible al solicitante"
              name="resolution"
              rows={3}
              defaultValue={item.resolution ?? ""}
              required
              minLength={3}
              maxLength={6000}
            />
          </div>
        )}
      </fieldset>
      <FormError
        error={
          agents.error
            ? statusText(agents.error)
            : save.error
              ? statusText(save.error)
              : ""
        }
      />
      <Button
        type="submit"
        variant="outline"
        className="justify-self-start"
        disabled={!agents.data || save.isPending}
      >
        Guardar cambios
      </Button>
    </form>
  );
}

function Reply({
  item,
  staff,
  onSave,
}: {
  item: Ticket;
  staff: boolean;
  onSave: (item: Ticket) => Promise<void>;
}) {
  const save = useMutation({
    mutationFn: (form: FormData) =>
      api(`/v1/support/tickets/${item.id}/messages`, {
        method: "POST",
        schema: ticketDetail,
        body: ticketReply.parse({
          body: value(form, "body"),
          internal: form.has("internal"),
        }),
      }),
    onSuccess: onSave,
  });
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(new FormData(event.currentTarget));
      }}
    >
      <TextArea
        label="Mensaje"
        name="body"
        rows={3}
        required
        minLength={3}
        maxLength={6000}
      />
      {staff && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="internal" /> Nota interna de soporte
        </label>
      )}
      <FormError error={save.error ? statusText(save.error) : ""} />
      <Button
        type="submit"
        className="justify-self-start"
        disabled={save.isPending}
      >
        Enviar mensaje
      </Button>
    </form>
  );
}

function Conversation({
  id,
  staff,
  refresh,
}: {
  id: string;
  staff: boolean;
  refresh: () => Promise<unknown>;
}) {
  const { scope } = useSupportScope();
  const client = useQueryClient();
  const [cursor, setCursor] = useState<string>();
  const queryKey = [...scope, "support-ticket", id];
  const detail = useQuery({
    queryKey: [...queryKey, cursor],
    queryFn: ({ signal }) =>
      api(
        `/v1/support/tickets/${id}?limit=30${cursor ? "&cursor=" + cursor : ""}`,
        { schema: ticketDetail, signal },
      ),
  });
  async function onSave(updated: Ticket) {
    client.setQueryData([...queryKey, undefined], updated);
    setCursor(undefined);
    await Promise.all([client.invalidateQueries({ queryKey }), refresh()]);
  }
  const item = detail.data;
  if (!item)
    return <QueryFeedback pending={detail.isPending} error={detail.error} />;
  return (
    <article
      aria-label="Detalle del ticket"
      className="grid min-w-0 gap-5 rounded-xl border bg-card p-5"
    >
      <header>
        <p className="text-sm text-muted-foreground">
          {item.code} · {priorities[item.priority]} ·{" "}
          {ticketStates[item.status]}
        </p>
        <h2 className="mt-1 break-words text-xl font-semibold">
          {item.subject}
        </h2>
      </header>
      <FirstResponse item={item} />
      {staff && item.status !== "cerrado" && (
        <ManageTicket
          key={`manage-${item.rowVersion}`}
          item={item}
          onSave={onSave}
        />
      )}
      <section aria-label="Conversación" className="grid gap-3">
        <h3 className="font-semibold">Conversación</h3>
        <div className="flex flex-wrap gap-2">
          {item.previousCursor && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCursor(item.previousCursor ?? undefined)}
            >
              Mensajes anteriores
            </Button>
          )}
          {cursor && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCursor(undefined)}
            >
              Mensajes recientes
            </Button>
          )}
        </div>
        {item.messages.map((message) => (
          <article
            key={message.id}
            className={
              message.internal
                ? "rounded-lg border border-amber-500/40 bg-amber-500/10 p-3"
                : "rounded-lg border p-3"
            }
          >
            <header className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">
                {message.internal
                  ? "Nota interna"
                  : message.author === "soporte"
                    ? "Soporte"
                    : "Solicitante"}
              </span>
              <time dateTime={message.createdAt}>
                {localTime(message.createdAt)}
              </time>
            </header>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm">
              {message.body}
            </p>
          </article>
        ))}
      </section>
      {item.status !== "cerrado" && item.status !== "resuelto" && (
        <Reply
          key={`reply-${item.rowVersion}`}
          item={item}
          staff={staff}
          onSave={onSave}
        />
      )}
    </article>
  );
}

export function TicketWorkspace({ initialTicket }: { initialTicket?: string }) {
  const { scope, manage, publish } = useSupportScope();
  const client = useQueryClient();
  const [queue, setQueue] = useState(manage);
  const [selected, setSelected] = useState(initialTicket);
  const [creating, setCreating] = useState(false);
  const [cursor, setCursor] = useState<string>();
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const params = new URLSearchParams({ limit: "15" });
  if (status) params.set("status", status);
  if (priority) params.set("priority", priority);
  if (cursor) params.set("cursor", cursor);
  const listKey = [...scope, "support-list"];
  const list = useQuery({
    queryKey: [...listKey, queue, params.toString()],
    queryFn: ({ signal }) =>
      api(`/v1/${queue ? "platform/" : ""}support/tickets?${params}`, {
        schema: pageOf(ticket),
        signal,
      }),
  });
  function openView(agentQueue: boolean) {
    setQueue(agentQueue);
    setCursor(undefined);
    setSelected(undefined);
    setCreating(false);
    setStatus("");
    setPriority("");
  }
  async function refresh() {
    await client.invalidateQueries({ queryKey: listKey });
  }
  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <ModuleTitle>Soporte</ModuleTitle>
        <div className="flex flex-wrap gap-4 text-sm">
          <Link href="/ayuda" className="underline underline-offset-4">
            Centro de ayuda
          </Link>
          {publish && (
            <Link
              href="/app/soporte/articulos"
              className="underline underline-offset-4"
            >
              Editar artículos
            </Link>
          )}
        </div>
      </header>
      {manage && (
        <div aria-label="Vista de soporte" className="flex flex-wrap gap-2">
          <Button
            aria-pressed={queue}
            variant={queue ? "default" : "outline"}
            onClick={() => openView(true)}
          >
            Bandeja de soporte
          </Button>
          <Button
            aria-pressed={!queue}
            variant={!queue ? "default" : "outline"}
            onClick={() => openView(false)}
          >
            Mis tickets
          </Button>
        </div>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.5fr)]">
        <section
          aria-label={queue ? "Bandeja" : "Mis tickets"}
          className="grid gap-4 rounded-xl border p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">
              {queue ? "Tickets de soporte" : "Mis tickets"}
            </h2>
            {!queue && (
              <Button
                size="sm"
                onClick={() => {
                  setSelected(undefined);
                  setCreating(true);
                }}
              >
                Nuevo ticket
              </Button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Select
              label="Estado"
              value={status}
              options={ticketStates}
              onChange={(e) => {
                setStatus(e.target.value);
                setCursor(undefined);
              }}
            >
              <option value="">Todos</option>
            </Select>
            <Select
              label="Prioridad"
              value={priority}
              options={priorities}
              onChange={(e) => {
                setPriority(e.target.value);
                setCursor(undefined);
              }}
            >
              <option value="">Todas</option>
            </Select>
          </div>
          <QueryFeedback
            pending={list.isPending}
            error={list.error}
            empty={list.data?.items.length === 0}
          >
            No hay tickets en esta vista.
          </QueryFeedback>
          <ul className="divide-y">
            {list.data?.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-pressed={selected === item.id}
                  onClick={() => {
                    setCreating(false);
                    setSelected(item.id);
                  }}
                  className={`w-full rounded-md px-3 py-3 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring ${selected === item.id ? "bg-muted" : ""}`}
                >
                  <span className="block text-xs text-muted-foreground">
                    {item.code} · {item.priority} · {ticketStates[item.status]}
                  </span>
                  <span className="block break-words text-sm font-medium">
                    {item.subject}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Pagination
            cursor={cursor}
            next={list.data?.nextCursor}
            change={setCursor}
          />
        </section>
        {creating ? (
          <NewTicket
            onOpen={async (item) => {
              openView(false);
              setSelected(item.id);
              await refresh();
            }}
          />
        ) : selected ? (
          <Conversation
            key={selected}
            id={selected}
            staff={queue}
            refresh={refresh}
          />
        ) : (
          <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
            Selecciona un ticket para ver su conversación y estado.
          </div>
        )}
      </div>
    </section>
  );
}
