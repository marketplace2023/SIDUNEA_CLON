"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  announceInput,
  callInput,
  loadInput,
} from "@repo/contracts/customs/exchange";
import { messagePage, saved } from "@repo/contracts/ops/messages";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText } from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";
import { ActionForm, Fold, Select, type Option } from "./form";

const states = {
  entregado: "Espera a la terminal",
  aceptado: "Aceptada",
  rechazado: "Rechazada",
  sustituido: "Sustituida",
};
function useSend() {
  const { scope } = usePurchasingScope();
  const client = useQueryClient();
  const [invalid, setInvalid] = useState("");
  const send = useMutation({
    mutationFn: ({
      path,
      body,
    }: {
      path: string;
      body: object;
      form: HTMLFormElement;
    }) => api(`/v1/customs/${path}`, { method: "POST", body, schema: saved }),
    onSuccess: async (_, { form }) => {
      form.reset();
      await client.invalidateQueries({ queryKey: [...scope, "messages"] });
    },
  });
  const feedback = (
    <>
      <FormError
        error={invalid || (send.error ? statusText(send.error) : "")}
      />
      {send.isSuccess && !invalid && (
        <p role="status" className="text-sm">
          Enviado a la terminal. Su respuesta llega a Mensajes.
        </p>
      )}
    </>
  );
  return { send, feedback, setInvalid };
}
const ship = (
  <>
    <Field
      name="length"
      label="Eslora (m)"
      type="number"
      min="1"
      step="0.01"
      required
    />
    <Field
      name="draft"
      label="Calado (m)"
      type="number"
      min="0.1"
      step="0.01"
      required
    />
    <Field name="etd" label="Salida estimada" type="datetime-local" required />
  </>
);
/** Del manifiesto salen el aviso de escala y la lista de descarga. Repetirlo tras un cambio los sustituye. */
export function Announce({ id, terminal }: { id: string; terminal: string }) {
  const { send, feedback, setInvalid } = useSend();
  return (
    <Fold title={"Anunciar la escala a " + terminal}>
      <p className="text-muted-foreground">
        La terminal recibe el aviso de llegada y la lista de contenedores por
        descargar. Si algo cambia, anúnciala otra vez.
      </p>
      <ActionForm
        label="Enviar aviso y lista"
        submit={(values, form) => {
          const body = announceInput.safeParse(values);
          setInvalid(body.success ? "" : "Revisa la eslora y el calado.");
          if (body.success)
            send.mutate({
              path: `manifests/${id}/announce`,
              body: body.data,
              form,
            });
        }}
      >
        {ship}
      </ActionForm>
      {feedback}
    </Fold>
  );
}
function LoadList({ id }: { id: string }) {
  const { send, feedback, setInvalid } = useSend();
  return (
    <Fold title="Enviar lista de carga">
      <form
        className="grid gap-3"
        aria-label="Lista de carga"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const rows = String(new FormData(form).get("rows"))
            .split("\n")
            .filter((line) => line.trim())
            .map((line) => line.split(/[;\t]/).map((cell) => cell.trim()));
          const body = loadInput.safeParse({
            containers: rows.map(([number, isoType, seal, booking, group]) => ({
              number,
              isoType,
              seal,
              booking,
              ...(group && { cargoClass: group }),
            })),
          });
          const line = body.error?.issues[0]?.path[1];
          setInvalid(
            body.success
              ? ""
              : typeof line === "number"
                ? `Revisa la línea ${line + 1}.`
                : "Escribe al menos un contenedor y no los repitas.",
          );
          if (body.success)
            send.mutate({
              path: `vessel-calls/${id}/load-list`,
              body: body.data,
              form,
            });
        }}
      >
        <label className="grid gap-1.5 font-medium">
          Contenedores, uno por línea
          <textarea
            name="rows"
            rows={5}
            required
            placeholder="MSCU6639870;42G1;S-100;RESERVA-1"
            className="w-full rounded-lg border border-input bg-background px-3 py-2.5 font-mono text-sm"
          />
        </label>
        <p className="text-muted-foreground">
          Número, tipo ISO, precinto y reserva, separados por punto y coma.
          Puedes añadir la clase de carga al final. Se puede pegar desde Excel.
        </p>
        <Button className="justify-self-start" disabled={send.isPending}>
          Enviar lista
        </Button>
      </form>
      {feedback}
    </Fold>
  );
}
export function VesselCalls({ terminals }: { terminals: Option[] }) {
  const { scope } = usePurchasingScope();
  const { send, feedback, setInvalid } = useSend();
  const query = useQuery({
    queryKey: [...scope, "messages", "calls"],
    staleTime: 0,
    queryFn: ({ signal }) =>
      api("/v1/messages?box=enviados&type=CALINF&limit=20", {
        schema: messagePage,
        signal,
      }),
  });
  const calls = query.data?.items.filter(
    (item) => item.status !== "sustituido",
  );
  return (
    <section
      aria-label="Escalas anunciadas"
      className="grid min-w-0 content-start gap-4 rounded-xl border bg-card p-5"
    >
      <h2 className="font-semibold">Escalas anunciadas</h2>
      <FormError error={query.error ? statusText(query.error) : ""} />
      {calls && !calls.length && (
        <p className="text-sm text-muted-foreground">
          Anuncia la escala desde un manifiesto transmitido.
        </p>
      )}
      {calls?.map((item) => (
        <article
          key={item.id}
          aria-label={item.title}
          className="grid gap-2 border-t pt-3 text-sm"
        >
          <strong>{item.title}</strong>
          <span className="text-muted-foreground">
            {item.partner} · {states[item.status]}
            {item.reason && " · " + item.reason}
          </span>
          {item.status !== "rechazado" && <LoadList id={item.id} />}
        </article>
      ))}
      <Fold title="Anunciar un buque que solo viene a cargar">
        <ActionForm
          label="Anunciar buque"
          submit={(values, form) => {
            const body = callInput.safeParse(values);
            setInvalid(
              body.success
                ? ""
                : "Revisa el IMO, las medidas y que la salida sea posterior a la llegada.",
            );
            if (body.success)
              send.mutate({ path: "vessel-calls", body: body.data, form });
          }}
        >
          <Select name="terminalId" label="Terminal" items={terminals} />
          <Field name="name" label="Buque" required />
          <Field
            name="imo"
            label="Número IMO (siete dígitos)"
            pattern="[0-9]{7}"
            inputMode="numeric"
            required
          />
          <Field
            name="flag"
            label="Bandera (dos letras)"
            pattern="[A-Za-z]{2}"
            required
          />
          <Field name="voyage" label="Viaje" required />
          <Field
            name="eta"
            label="Llegada estimada"
            type="datetime-local"
            required
          />
          {ship}
        </ActionForm>
        {feedback}
      </Fold>
    </section>
  );
}
