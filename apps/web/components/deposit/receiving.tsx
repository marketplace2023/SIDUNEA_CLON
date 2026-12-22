"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { pageOf } from "@repo/contracts/common/page";
import {
  arrivalInput,
  arrivalOrder,
  confirmInput,
  placementChoice,
  receptionAct,
  receptionReview,
} from "@repo/contracts/agd/reception";
import { contractEvidence } from "@repo/contracts/agd/setup";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import { Select, TextArea } from "@/components/support/support-ui";
import {
  localTime,
  Pagination,
  QueryFeedback,
  usePurchasingScope,
} from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";
import { ReceptionFollowup } from "./followup";

type Arrival = z.output<typeof arrivalOrder>;
type Act = z.output<typeof receptionAct>;
const card = "grid min-w-0 gap-4 rounded-xl border bg-card p-5";
const quantity = (value: string | number) =>
  new Intl.NumberFormat("es-VE", { maximumFractionDigits: 4 }).format(
    Number(value),
  );
const orderStates = {
  autorizada: "Autorizada",
  en_recepcion: "En recepción",
  recibida: "Recibida",
  cerrada: "Cerrada",
};

function ArrivalForm({
  order,
  changed,
}: {
  order: Arrival;
  changed: () => Promise<unknown>;
}) {
  const arrival = useMutation({
    mutationFn: (data: FormData) =>
      api(`/v1/agd/inbound-orders/${order.id}/arrive`, {
        method: "POST",
        ifMatch: order.rowVersion,
        schema: receptionReview,
        body: arrivalInput.parse({
          warehouseId: value(data, "warehouse"),
          vehiclePlate: value(data, "plate"),
          driverName: value(data, "driver"),
          driverNationalId: value(data, "nationalId"),
          transportDocument: value(data, "transport"),
          verified: data.has("verified"),
        }),
      }),
    onSuccess: changed,
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        arrival.mutate(new FormData(event.currentTarget));
      }}
    >
      <Select
        name="warehouse"
        label="Almacén receptor"
        required
        defaultValue={
          order.warehouses.length === 1 ? order.warehouses[0]?.id : ""
        }
        options={Object.fromEntries(
          order.warehouses.map((item) => [
            item.id,
            `${item.code} · ${item.name}`,
          ]),
        )}
      >
        <option value="">Selecciona un almacén</option>
      </Select>
      {order.warehouses.length === 0 && (
        <Link
          href="/app/wms/supervisor"
          className="text-sm underline underline-offset-4"
        >
          Consultar almacenes del recinto
        </Link>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          name="plate"
          label="Placa del vehículo"
          autoComplete="off"
          required
          minLength={2}
          maxLength={20}
        />
        <Field
          name="transport"
          label="Referencia del documento de transporte"
          required
          minLength={2}
          maxLength={150}
        />
        <Field
          name="driver"
          label="Nombre del conductor"
          autoComplete="off"
          required
          minLength={2}
          maxLength={150}
        />
        <Field
          name="nationalId"
          label="Identificación del conductor"
          autoComplete="off"
          required
          minLength={3}
          maxLength={40}
        />
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="verified"
          required
          className="mt-0.5 size-4"
        />
        Verifiqué el vehículo, la identificación del conductor y el documento de
        transporte.
      </label>
      <FormError error={arrival.error ? statusText(arrival.error) : ""} />
      <Button
        type="submit"
        disabled={arrival.isPending || order.warehouses.length === 0}
        className="justify-self-start"
      >
        Registrar llegada
      </Button>
    </form>
  );
}

function ConfirmForm({
  order,
  warehouseId,
  changed,
}: {
  order: Arrival;
  warehouseId: string;
  changed: () => Promise<unknown>;
}) {
  const { scope } = usePurchasingScope();
  const locations = useQuery({
    queryKey: [...scope, "placements", warehouseId],
    queryFn: ({ signal }) =>
      api(`/v1/wms/warehouses/${warehouseId}/placements`, {
        schema: z.array(placementChoice),
        signal,
      }),
  });
  const confirm = useMutation({
    mutationFn: (data: FormData) =>
      api(`/v1/agd/inbound-orders/${order.id}/confirm`, {
        method: "POST",
        ifMatch: order.rowVersion,
        schema: receptionAct,
        body: confirmInput.parse({
          carrierRepresentative: value(data, "representative"),
          receivedSeal: value(data, "receivedSeal").trim() || undefined,
          remarks: value(data, "remarks") || undefined,
          storageLocationId: value(data, "storage") || undefined,
          quarantineLocationId: value(data, "quarantine") || undefined,
        }),
      }),
    onSuccess: changed,
  });
  const options = (kind: "almacenaje" | "cuarentena") =>
    Object.fromEntries(
      (locations.data ?? [])
        .filter(
          (location) => location.kind === kind && location.maxWeightKg === null,
        )
        .map((item) => [
          item.id,
          `${item.zone} / ${item.code} · ${item.maxUnits - item.usedUnits} libres`,
        ]),
    );
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        confirm.mutate(new FormData(event.currentTarget));
      }}
    >
      <Field
        name="receivedSeal"
        label="Precinto observado (obligatorio para transferencias de terminal)"
        maxLength={48}
      />
      <Field
        name="representative"
        label="Representante del transportista"
        required
        minLength={2}
        maxLength={150}
      />
      <TextArea
        name="remarks"
        label="Observaciones del acta"
        rows={3}
        maxLength={1500}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          name="storage"
          label="Ubicación inicial de mercancía conforme"
          options={options("almacenaje")}
        >
          <option value="">Pendiente de ubicar</option>
        </Select>
        <Select
          name="quarantine"
          label="Ubicación inicial de cuarentena"
          options={options("cuarentena")}
        >
          <option value="">Cuarentena pendiente de ubicar</option>
        </Select>
      </div>
      <p className="text-sm text-muted-foreground">
        Las ubicaciones con límite de peso se asignan desde WMS al registrar el
        peso.
      </p>
      <FormError error={confirm.error ? statusText(confirm.error) : ""} />
      <Button
        type="submit"
        className="justify-self-start"
        disabled={confirm.isPending}
      >
        Confirmar recepción y emitir acta
      </Button>
    </form>
  );
}

function SignedActForm({
  orderId,
  act,
  refresh,
}: {
  orderId: string;
  act: Act;
  refresh: () => Promise<unknown>;
}) {
  const { scope } = usePurchasingScope();
  const options = useQuery({
    queryKey: [...scope, "signed-reception-options"],
    queryFn: ({ signal }) =>
      api("/v1/agd/reception-signatures", {
        schema: z.array(contractEvidence),
        signal,
      }),
  });
  const attach = useMutation({
    mutationFn: (versionId: string) =>
      api(`/v1/agd/inbound-orders/${orderId}/signed-act`, {
        method: "PATCH",
        body: { versionId },
        ifMatch: act.rowVersion,
        schema: receptionAct,
      }),
    onSuccess: refresh,
  });
  if (act.signedVersionId)
    return (
      <Link
        href={`/v1/document-versions/${act.signedVersionId}/content?inline=1`}
        className="text-sm underline underline-offset-4"
      >
        Abrir acta firmada
      </Link>
    );
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">
        Vincular el acta firmada
      </summary>
      <form
        className="mt-3 grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          attach.mutate(value(new FormData(event.currentTarget), "version"));
        }}
      >
        <Select
          name="version"
          label="Acta firmada en Documentos"
          required
          options={Object.fromEntries(
            (options.data ?? []).map((item) => [
              item.id,
              `${item.title} · Versión ${item.version}`,
            ]),
          )}
        >
          <option value="">Selecciona una versión</option>
        </Select>
        <Link
          href="/app/documentos"
          className="text-sm underline underline-offset-4"
        >
          Cargar la copia firmada en Documentos
        </Link>
        <FormError
          error={
            attach.error
              ? statusText(attach.error)
              : options.error
                ? statusText(options.error)
                : ""
          }
        />
        <Button
          type="submit"
          variant="outline"
          className="justify-self-start"
          disabled={attach.isPending || !options.data?.length}
        >
          Vincular documento firmado
        </Button>
      </form>
    </details>
  );
}

export function ReceptionRecord({ orderId }: { orderId: string }) {
  const { scope, profile } = usePurchasingScope();
  const agd = profile.memberships.some(
    (m) =>
      m.organizationId === profile.active?.organizationId && m.kind === "agd",
  );
  const reviews = useQuery({
    queryKey: [...scope, "reception-review", orderId],
    queryFn: ({ signal }) =>
      api(`/v1/agd/inbound-orders/${orderId}/reception`, {
        schema: receptionReview,
        signal,
      }),
    refetchInterval: (query) =>
      query.state.data?.act?.pdfReady ? false : 4000,
  });
  const act = reviews.data?.act;
  if (!act)
    return <QueryFeedback pending={reviews.isPending} error={reviews.error} />;
  const received = act.lines.reduce(
    (sum, line) => sum + Number(line.received),
    0,
  );
  const damaged = act.lines.reduce(
    (sum, line) => sum + Number(line.damaged),
    0,
  );
  const uom = act.lines[0]?.uom;
  return (
    <section className="grid gap-4" aria-label="Acta de recepción">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">Acta {act.code}</h3>
          {act.receivedSeal && <p>Precinto observado {act.receivedSeal}</p>}
          {act.codecoReference && (
            <p className="break-all">CODECO de salida {act.codecoReference}</p>
          )}
          {act.coarri && (
            <div className="space-y-1">
              <p className="break-words">
                COARRI {act.coarri.reference} · Viaje {act.coarri.voyage} ·{" "}
                {act.coarri.container}
              </p>
              <p
                className={
                  act.coarri.sealMismatch ? "text-destructive" : undefined
                }
              >
                {act.coarri.seal === null
                  ? "Aviso sin precinto informado"
                  : `Precinto COARRI ${act.coarri.seal} · ${act.coarri.sealMismatch ? "Distinto al observado" : "Coincide con el observado"}`}
              </p>
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            {act.receiptCode} · {localTime(act.confirmedAt)} · {act.warehouse}
          </p>
        </div>
        <div className="flex flex-wrap gap-3 text-sm">
          {act.pdfReady ? (
            <Link
              href={`/v1/agd/inbound-orders/${orderId}/reception/pdf`}
              className="underline underline-offset-4"
            >
              Descargar acta PDF
            </Link>
          ) : (
            <span role="status" className="text-muted-foreground">
              Generando PDF…
            </span>
          )}
          {agd && profile.permissions.includes("wms.stock.read") && (
            <Link
              href={`/app/wms/recepciones/${act.receiptId}/etiquetas`}
              className="underline underline-offset-4"
            >
              Imprimir etiquetas
            </Link>
          )}
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-3 rounded-lg bg-muted/60 p-4 text-sm">
        <div>
          <dt>Recibidos</dt>
          <dd className="font-semibold">
            {quantity(received)} {uom}
          </dd>
        </div>
        <div>
          <dt>Conformes</dt>
          <dd className="font-semibold">
            {quantity(received - damaged)} {uom}
          </dd>
        </div>
        <div>
          <dt>Cuarentena</dt>
          <dd className="font-semibold">
            {quantity(damaged)} {uom}
          </dd>
        </div>
      </dl>
      <ul className="divide-y rounded-lg border">
        {act.lines.map((line) => (
          <li key={line.lineNo} className="grid gap-2 p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="font-medium">
                {line.lineNo}. {line.description}
                {line.blReference ? ` · BL ${line.blReference}` : ""}
              </p>
              <p>
                {quantity(line.received)} de {quantity(line.expected)}{" "}
                {line.uom}
              </p>
            </div>
            <p className="text-muted-foreground">
              Conteo: {quantity(line.first.quantity)} · Dañados:{" "}
              {quantity(line.first.damaged)}
              {line.second
                ? ` · Reconteo: ${quantity(line.second.quantity)} · Dañados: ${quantity(line.second.damaged)}`
                : ""}
            </p>
            {line.lot && (
              <p className="text-muted-foreground">
                Lote {line.lot} · {line.custody}
              </p>
            )}
            {agd &&
              [
                ...line.first.photoVersionIds,
                ...(line.second?.photoVersionIds ?? []),
              ].map((id, index) => (
                <Link
                  key={id}
                  href={`/v1/document-versions/${id}/content?inline=1`}
                  className="justify-self-start underline underline-offset-4"
                >
                  Fotografía {index + 1}
                </Link>
              ))}
          </li>
        ))}
      </ul>
      <ReceptionFollowup orderId={orderId} />
      {profile.permissions.includes("agd.reception.confirm") && (
        <SignedActForm orderId={orderId} act={act} refresh={reviews.refetch} />
      )}
    </section>
  );
}

function ActiveReception({
  order,
  changed,
}: {
  order: Arrival;
  changed: () => Promise<unknown>;
}) {
  const { scope, profile } = usePurchasingScope();
  const canReview = profile.permissions.includes("agd.custody.read");
  const review = useQuery({
    enabled: canReview,
    queryKey: [...scope, "reception-review", order.id],
    queryFn: ({ signal }) =>
      api(`/v1/agd/inbound-orders/${order.id}/reception`, {
        schema: receptionReview,
        signal,
      }),
    refetchInterval: 4000,
  });
  if (!canReview)
    return (
      <p role="status" className="text-sm">
        La llegada está registrada y la recepción quedó abierta en WMS.
      </p>
    );
  if (!review.data)
    return <QueryFeedback pending={review.isPending} error={review.error} />;
  if (
    review.data.status === "contada" &&
    profile.permissions.includes("agd.reception.confirm")
  )
    return (
      <ConfirmForm
        order={order}
        warehouseId={review.data.warehouseId}
        changed={changed}
      />
    );
  return (
    <p role="status" className="rounded-lg bg-muted/60 p-4 text-sm">
      {review.data.status === "contada"
        ? "Conteos completos. Pendiente de confirmación."
        : "WMS está registrando el conteo y los reconteos pendientes."}
    </p>
  );
}

export function ReceptionDesk() {
  const { scope, profile } = usePurchasingScope();
  const client = useQueryClient();
  const [selected, setSelected] = useState<string>();
  const [cursor, setCursor] = useState<string>();
  const allowed = profile.permissions.includes("agd.gate.operate");
  const list = useQuery({
    enabled: allowed,
    queryKey: [...scope, "reception-queue", cursor],
    queryFn: ({ signal }) =>
      api(
        `/v1/agd/reception-queue?limit=15${cursor ? "&cursor=" + cursor : ""}`,
        { schema: pageOf(arrivalOrder), signal },
      ),
  });
  const order = list.data?.items.find((item) => item.id === selected);
  const changed = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: [...scope, "reception-queue"] }),
      client.invalidateQueries({ queryKey: [...scope, "reception-review"] }),
      client.invalidateQueries({ queryKey: [...scope, "deposit-inbounds"] }),
      client.invalidateQueries({ queryKey: [...scope, "deposit-sites"] }),
    ]);
  if (!allowed) return <p>Tu rol no tiene acceso al registro de llegadas.</p>;
  return (
    <section className="grid gap-5">
      <ModuleTitle>Recepción de mercancía</ModuleTitle>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(260px,0.75fr)_minmax(0,1.4fr)]">
        <section className={card} aria-label="Ingresos del recinto">
          <h2 className="font-semibold">Ingresos del recinto</h2>
          <QueryFeedback
            pending={list.isPending}
            error={list.error}
            empty={list.data?.items.length === 0}
          >
            No hay ingresos autorizados en este recinto.
          </QueryFeedback>
          <ul className="divide-y">
            {list.data?.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => setSelected(item.id)}
                  aria-pressed={selected === item.id}
                  className={`w-full rounded-md px-3 py-2.5 text-left hover:bg-muted ${selected === item.id ? "bg-muted" : ""}`}
                >
                  <span className="block font-medium">
                    {item.code} · {orderStates[item.status]}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {item.siteName} · {localTime(item.expectedAt)}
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
        {order ? (
          <article className={card}>
            <div>
              <p className="text-sm text-muted-foreground">
                {order.siteName} · {orderStates[order.status]}
              </p>
              <h2 className="text-xl font-semibold">{order.code}</h2>
            </div>
            {order.status === "autorizada" && (
              <ArrivalForm key={order.id} order={order} changed={changed} />
            )}
            {order.status === "en_recepcion" && (
              <ActiveReception key={order.id} order={order} changed={changed} />
            )}
            {(order.status === "recibida" || order.status === "cerrada") &&
              (profile.permissions.includes("agd.custody.read") ? (
                <ReceptionRecord orderId={order.id} />
              ) : (
                <p className="text-sm">La recepción está confirmada.</p>
              ))}
          </article>
        ) : (
          <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
            Selecciona una orden de ingreso.
          </p>
        )}
      </div>
    </section>
  );
}
