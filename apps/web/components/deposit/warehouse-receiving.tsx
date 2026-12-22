"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import Link from "next/link";
import { pageOf } from "@repo/contracts/common/page";
import {
  blindReceipt,
  countInput,
  countPhoto,
  handlingUnit,
  placementChoice,
  putawayInput,
  quarantineEvidence,
  quarantineInput,
  quarantineResolutionInput,
  splitInput,
  splitResult,
  ssccInput,
} from "@repo/contracts/agd/reception";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import { Select } from "@/components/support/support-ui";
import {
  Pagination,
  QueryFeedback,
  usePurchasingScope,
} from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";
import { Kardex } from "./kardex";
import { CycleCounts } from "./cycle-counts";
import { Adjustments } from "./adjustments";
import { Picking } from "./picking";

type Receipt = z.output<typeof blindReceipt>;
type Line = Receipt["lines"][number];
type Unit = z.output<typeof handlingUnit>;
const panel = "grid min-w-0 gap-4 rounded-xl border bg-card p-5";
const stockLabels = {
  recepcion: "Pendiente de ubicar",
  disponible: "Disponible",
  cuarentena: "Cuarentena",
  preparado: "Preparado",
  despachado: "Despachado",
  baja: "Baja",
};

function CountForm({
  receipt,
  line,
  changed,
}: {
  receipt: Receipt;
  line: Line;
  changed: (item: Receipt) => Promise<unknown>;
}) {
  const photos = useRef(new WeakMap<File, string>());
  const count = useMutation({
    mutationFn: async (form: FormData) => {
      const files = form
        .getAll("photos")
        .filter((item): item is File => item instanceof File && item.size > 0);
      if (files.length > 6) throw new Error("PHOTO_LIMIT");
      const details = {
        lineId: line.id,
        stage: line.stage === "reconteo" ? "reconteo" : "conteo",
        quantity: value(form, "quantity"),
        damaged: value(form, "damaged"),
      };
      countInput.parse(details);
      const photoVersionIds: string[] = [];
      for (const image of files) {
        const body = new FormData();
        body.set("file", image);
        const key = photos.current.get(image) ?? crypto.randomUUID();
        photos.current.set(image, key);
        const attached = await api(
          `/v1/wms/receipts/${receipt.id}/photos?lineId=${line.id}`,
          {
            method: "POST",
            body,
            idempotencyKey: key,
            schema: countPhoto,
          },
        );
        photoVersionIds.push(attached.versionId);
      }
      return api(`/v1/wms/receipts/${receipt.id}/count`, {
        method: "POST",
        body: countInput.parse({ ...details, photoVersionIds }),
        ifMatch: receipt.rowVersion,
        schema: blindReceipt,
      });
    },
    onSuccess: changed,
  });
  return (
    <form
      className="grid gap-3 rounded-lg border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        count.mutate(new FormData(event.currentTarget));
      }}
    >
      <h3 className="font-semibold">
        {line.stage === "reconteo" ? "Reconteo ciego" : "Conteo ciego"} ·{" "}
        {line.description}
      </h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label={`Cantidad contada (${line.uom})`}
          name="quantity"
          type="number"
          min={0}
          step="0.0001"
          required
          inputMode="decimal"
        />
        <Field
          label={`Cantidad dañada (${line.uom})`}
          name="damaged"
          type="number"
          min={0}
          step="0.0001"
          defaultValue="0"
          required
          inputMode="decimal"
        />
      </div>
      <Field
        label="Fotografías JPG o PNG (hasta 6)"
        type="file"
        name="photos"
        multiple
        accept="image/jpeg,image/png"
      />
      <FormError
        error={
          count.error?.message === "PHOTO_LIMIT"
            ? "Selecciona hasta 6 fotografías."
            : count.error
              ? statusText(count.error)
              : ""
        }
      />
      <Button
        type="submit"
        disabled={count.isPending}
        className="min-h-11 justify-self-start"
      >
        {line.stage === "reconteo" ? "Registrar reconteo" : "Registrar conteo"}
      </Button>
    </form>
  );
}

function BlindPanel({ id }: { id: string }) {
  const { scope } = usePurchasingScope();
  const cache = useQueryClient();
  const [selected, setSelected] = useState<string>();
  const key = [...scope, "blind-receipt", id];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api(`/v1/wms/receipts/${id}`, { schema: blindReceipt, signal }),
  });
  const item = query.data;
  if (!item)
    return <QueryFeedback pending={query.isPending} error={query.error} />;
  const current = item.lines.find(
    (line) => line.id === selected && line.canCount,
  );
  return (
    <article className={panel}>
      <div>
        <p className="text-sm text-muted-foreground">{item.warehouse}</p>
        <h2 className="text-xl font-semibold">{item.code}</h2>
      </div>
      {item.status !== "abierta" && (
        <p role="status" className="text-sm">
          Los conteos de esta recepción están completos.
        </p>
      )}
      <ul className="divide-y rounded-lg border">
        {item.lines.map((line) => (
          <li
            className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
            key={line.id}
          >
            <div>
              <p className="font-medium">
                {line.lineNo}. {line.description}
              </p>
              <p className="text-muted-foreground">
                {line.stage === "completa"
                  ? "Conteo completo"
                  : line.stage === "reconteo"
                    ? "Reconteo pendiente"
                    : "Por contar"}{" "}
                · {line.uom}
              </p>
            </div>
            {line.canCount && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                aria-label={`${line.stage === "reconteo" ? "Recontar" : "Contar"} ${line.description}`}
                onClick={() => setSelected(line.id)}
              >
                {line.stage === "reconteo" ? "Recontar" : "Contar"}
              </Button>
            )}
            {line.stage === "reconteo" &&
              !line.canCount &&
              item.status === "abierta" && (
                <p className="text-xs text-muted-foreground">
                  Debe recontar otra persona.
                </p>
              )}
          </li>
        ))}
      </ul>
      {current && (
        <CountForm
          key={current.id + ":" + current.stage}
          receipt={item}
          line={current}
          changed={async (updated) => {
            cache.setQueryData(key, updated);
            setSelected(undefined);
            await cache.invalidateQueries({
              queryKey: [...scope, "count-queue"],
            });
          }}
        />
      )}
      <Button
        variant="ghost"
        className="justify-self-start"
        onClick={() => void query.refetch()}
      >
        Actualizar recepción
      </Button>
    </article>
  );
}

function BlindQueue() {
  const { scope } = usePurchasingScope();
  const [cursor, setCursor] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const list = useQuery({
    queryKey: [...scope, "count-queue", cursor],
    queryFn: ({ signal }) =>
      api(`/v1/wms/receipts?limit=12${cursor ? "&cursor=" + cursor : ""}`, {
        schema: pageOf(blindReceipt),
        signal,
      }),
    refetchInterval: 8000,
  });
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(250px,0.8fr)_minmax(0,1.4fr)]">
      <section className={panel}>
        <h2 className="font-semibold">Recepciones en curso</h2>
        <QueryFeedback
          pending={list.isPending}
          error={list.error}
          empty={list.data?.items.length === 0}
        >
          No hay recepciones abiertas en este contexto.
        </QueryFeedback>
        <ul className="divide-y">
          {list.data?.items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={selected === item.id}
                onClick={() => setSelected(item.id)}
                className={`w-full rounded-md p-3 text-left hover:bg-muted ${selected === item.id ? "bg-muted" : ""}`}
              >
                <span className="block font-medium">{item.code}</span>
                <span className="block text-sm text-muted-foreground">
                  {item.warehouse}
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
      {selected ? (
        <BlindPanel key={selected} id={selected} />
      ) : (
        <p className="rounded-xl border border-dashed p-5 text-sm">
          Selecciona una recepción para empezar el conteo.
        </p>
      )}
    </div>
  );
}

function PutawayForm({
  unit,
  changed,
}: {
  unit: Unit;
  changed: () => Promise<unknown>;
}) {
  const { scope } = usePurchasingScope();
  const locations = useQuery({
    queryKey: [...scope, "placements", unit.warehouseId],
    queryFn: ({ signal }) =>
      api(`/v1/wms/warehouses/${unit.warehouseId}/placements`, {
        schema: z.array(placementChoice),
        signal,
      }),
  });
  const place = useMutation({
    mutationFn: (data: FormData) =>
      api(`/v1/wms/handling-units/${unit.id}/putaway`, {
        method: "POST",
        ifMatch: unit.rowVersion,
        schema: handlingUnit,
        body: putawayInput.parse({
          locationId: value(data, "location"),
          grossWeightKg: value(data, "weight") || undefined,
        }),
      }),
    onSuccess: changed,
  });
  const valid = (locations.data ?? []).filter(
    (item) =>
      item.kind ===
      (unit.stockStatus === "cuarentena" ? "cuarentena" : "almacenaje"),
  );
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        place.mutate(new FormData(event.currentTarget));
      }}
    >
      <Select
        name="location"
        label="Ubicación de destino"
        required
        options={Object.fromEntries(
          valid.map((item) => [
            item.id,
            `${item.zone} / ${item.code} · ${item.maxUnits - item.usedUnits} libres`,
          ]),
        )}
      >
        <option value="">Selecciona una ubicación</option>
      </Select>
      <Field
        name="weight"
        label="Peso bruto medido (kg)"
        type="number"
        min="0.0001"
        step="0.0001"
      />
      <FormError
        error={
          place.error
            ? statusText(place.error)
            : locations.error
              ? statusText(locations.error)
              : ""
        }
      />
      <Button
        type="submit"
        className="min-h-11 justify-self-start"
        disabled={place.isPending || !valid.length}
      >
        Confirmar ubicación
      </Button>
    </form>
  );
}

function SplitForm({
  unit,
  changed,
}: {
  unit: Unit;
  changed: () => Promise<unknown>;
}) {
  const split = useMutation({
    mutationFn: (data: FormData) => {
      const remainingKg = value(data, "remainingKg");
      const splitKg = value(data, "splitKg");
      return api(`/v1/wms/handling-units/${unit.id}/split`, {
        method: "POST",
        ifMatch: unit.rowVersion,
        schema: splitResult,
        body: splitInput.parse({
          quantity: value(data, "quantity"),
          weights:
            remainingKg || splitKg ? { remainingKg, splitKg } : undefined,
        }),
      });
    },
    onSuccess: changed,
  });
  const step = ["PAL", "CAJ", "UND"].includes(unit.uom) ? "1" : "0.0001";
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">Dividir unidad</summary>
      <form
        className="mt-3 grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          split.mutate(new FormData(event.currentTarget));
        }}
      >
        <Field
          name="quantity"
          label={`Cantidad de la nueva unidad (${unit.uom})`}
          type="number"
          min={step}
          step={step}
          required
        />
        <Field
          name="remainingKg"
          label="Peso medido de la unidad original (kg)"
          type="number"
          step="0.0001"
          min="0.0001"
        />
        <Field
          name="splitKg"
          label="Peso medido de la nueva unidad (kg)"
          type="number"
          step="0.0001"
          min="0.0001"
        />
        <FormError
          error={
            split.error instanceof z.ZodError
              ? "Revisa la cantidad y registra ambos pesos si pesaste las partes."
              : split.error
                ? statusText(split.error)
                : ""
          }
        />
        {split.data && (
          <p className="break-all text-sm" role="status">
            Nueva unidad: {split.data.child.lpn}
          </p>
        )}
        <Button
          type="submit"
          disabled={split.isPending}
          className="justify-self-start"
        >
          Confirmar división
        </Button>
      </form>
    </details>
  );
}

function SsccForm({
  unit,
  changed,
}: {
  unit: Unit;
  changed: () => Promise<unknown>;
}) {
  const register = useMutation({
    mutationFn: (data: FormData) =>
      api(`/v1/wms/handling-units/${unit.id}/sscc`, {
        method: "POST",
        ifMatch: unit.rowVersion,
        schema: handlingUnit,
        body: ssccInput.parse({ sscc: value(data, "sscc") }),
      }),
    onSuccess: changed,
  });
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        register.mutate(new FormData(event.currentTarget));
      }}
    >
      <Field
        label="SSCC-18 asignado por el proveedor"
        name="sscc"
        required
        maxLength={24}
        autoComplete="off"
      />
      <FormError
        error={
          register.error instanceof z.ZodError
            ? "Escanea un SSCC-18 válido o revisa sus 18 dígitos."
            : register.error
              ? statusText(register.error)
              : ""
        }
      />
      <Button
        type="submit"
        disabled={register.isPending}
        variant="outline"
        className="justify-self-start"
      >
        Asociar SSCC
      </Button>
    </form>
  );
}

function QuarantineForm({
  unit,
  changed,
}: {
  unit: Unit;
  changed: () => Promise<unknown>;
}) {
  const { scope } = usePurchasingScope();
  const current = unit.openQuarantine;
  const locations = useQuery({
    queryKey: [...scope, "placements", unit.warehouseId],
    queryFn: ({ signal }) =>
      api(`/v1/wms/warehouses/${unit.warehouseId}/placements`, {
        schema: z.array(placementChoice),
        signal,
      }),
  });
  const evidence = useQuery({
    queryKey: [...scope, "quarantine-evidence"],
    enabled: Boolean(current),
    queryFn: ({ signal }) =>
      api("/v1/wms/quarantine-evidence", {
        schema: z.array(quarantineEvidence),
        signal,
      }),
  });
  const change = useMutation({
    mutationFn: (data: FormData) => {
      const locationId = value(data, "locationId");
      const note = value(data, "note");
      if (current)
        return api(`/v1/wms/quarantine-cases/${current.id}/resolve`, {
          schema: handlingUnit,
          method: "POST",
          ifMatch: unit.rowVersion,
          body: quarantineResolutionInput.parse({
            locationId,
            versionId: value(data, "versionId"),
            resolution: note,
          }),
        });
      return api(`/v1/wms/handling-units/${unit.id}/quarantine`, {
        schema: handlingUnit,
        method: "POST",
        ifMatch: unit.rowVersion,
        body: quarantineInput.parse({
          locationId: locationId || undefined,
          reason: note,
        }),
      });
    },
    onSuccess: changed,
  });
  const allowed =
    locations.data?.filter(
      (item) => item.kind === (current ? "almacenaje" : "cuarentena"),
    ) ?? [];
  const label = current ? "Resolver cuarentena" : "Poner en cuarentena";
  const error = change.error ?? locations.error ?? evidence.error;
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">{label}</summary>
      <form
        className="mt-3 grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          change.mutate(new FormData(event.currentTarget));
        }}
      >
        <Field
          name="note"
          label={current ? "Resultado de la revisión" : "Motivo de cuarentena"}
          minLength={5}
          maxLength={1000}
          required
        />
        <Select
          name="locationId"
          label="Ubicación de destino"
          required={Boolean(current)}
          options={Object.fromEntries(
            allowed.map((item) => [item.id, item.zone + " / " + item.code]),
          )}
        >
          <option value="">
            {current
              ? "Selecciona una ubicación"
              : "Conservar ubicación actual"}
          </option>
        </Select>
        {current && (
          <>
            <Select
              name="versionId"
              label="Acta de cuarentena aprobada"
              required
              options={Object.fromEntries(
                (evidence.data ?? []).map((doc) => [doc.id, doc.title]),
              )}
            >
              <option value="">Selecciona un acta</option>
            </Select>
            {evidence.data?.length === 0 && (
              <p className="text-sm">
                Para resolver este caso, carga y revisa un acta de cuarentena en{" "}
                <Link href="/app/documentos" className="underline">
                  Documentos
                </Link>
                .
              </p>
            )}
          </>
        )}
        <FormError
          error={
            error instanceof z.ZodError
              ? "Revisa el motivo, la ubicación y el acta."
              : error
                ? statusText(error)
                : ""
          }
        />
        <Button
          type="submit"
          className="justify-self-start"
          disabled={
            change.isPending ||
            Boolean(current && (!allowed.length || !evidence.data?.length))
          }
        >
          {label}
        </Button>
      </form>
    </details>
  );
}

function UnitBoard() {
  const { scope, profile } = usePurchasingScope();
  const client = useQueryClient();
  const [lpn, setLpn] = useState("");
  const [cursor, setCursor] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const key = [...scope, "warehouse-units"];
  const list = useQuery({
    queryKey: [...key, lpn, cursor],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ limit: "15" });
      if (lpn) {
        const isSscc = /^(?:\]C1|\(00\)|\d+$)/.test(lpn);
        params.set(isSscc ? "sscc" : "lpn", lpn);
      }
      if (cursor) params.set("cursor", cursor);
      return api(`/v1/wms/handling-units?${params}`, {
        schema: pageOf(handlingUnit),
        signal,
      });
    },
  });
  const canMove = profile.permissions.includes("wms.stock.move");
  const canQuarantine = profile.permissions.includes("wms.quarantine.open");
  const canResolve = profile.permissions.includes("wms.quarantine.resolve");
  const unit =
    list.data?.items.find((item) => item.id === selected) ??
    (lpn ? list.data?.items[0] : undefined);
  const changed = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: key }),
      client.invalidateQueries({ queryKey: [...scope, "placements"] }),
      client.invalidateQueries({ queryKey: [...scope, "warehouse-kardex"] }),
      client.invalidateQueries({ queryKey: [...scope, "receipt-labels"] }),
    ]);
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(250px,0.8fr)_minmax(0,1.4fr)]">
      <section className={panel}>
        <form
          role="search"
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setLpn(value(new FormData(event.currentTarget), "lpn").trim());
            setCursor(undefined);
            setSelected(undefined);
          }}
        >
          <Field
            label="Escanear o escribir LPN o SSCC-18"
            name="lpn"
            type="search"
            autoComplete="off"
            maxLength={48}
          />
          <Button type="submit" className="justify-self-start">
            Buscar unidad
          </Button>
        </form>
        <QueryFeedback
          pending={list.isPending}
          error={list.error}
          empty={list.data?.items.length === 0}
        >
          No encontramos unidades en este contexto.
        </QueryFeedback>
        <ul className="divide-y">
          {list.data?.items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={item.id === unit?.id}
                onClick={() => setSelected(item.id)}
                className={`w-full break-all rounded-md px-2 py-3 text-left text-sm hover:bg-muted ${item.id === unit?.id ? "bg-muted" : ""}`}
              >
                <span className="block font-mono font-medium">{item.lpn}</span>
                <span className="block break-words text-muted-foreground">
                  {stockLabels[item.stockStatus]}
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
      {unit ? (
        <article className={panel}>
          <div>
            <p className="text-sm text-muted-foreground">{unit.lot}</p>
            <h2 className="break-all font-mono text-lg font-semibold">
              {unit.lpn}
            </h2>
          </div>
          <div className="space-y-1 text-sm">
            <p>
              {unit.description} · {unit.quantity} {unit.uom}
            </p>
            <p role="status">
              {stockLabels[unit.stockStatus]}
              {unit.location ? ` · ${unit.location}` : ""}
            </p>
            {unit.sscc && (
              <p>
                SSCC-18 <span className="font-mono">{unit.sscc}</span>
              </p>
            )}
            {unit.openQuarantine && (
              <p>Motivo de cuarentena: {unit.openQuarantine.reason}</p>
            )}
          </div>
          {((canResolve && unit.openQuarantine) ||
            (canQuarantine &&
              ["recepcion", "disponible", "preparado"].includes(
                unit.stockStatus,
              ))) && (
            <QuarantineForm
              key={unit.id + ":" + unit.rowVersion}
              unit={unit}
              changed={changed}
            />
          )}
          {canMove &&
            !unit.sscc &&
            !["despachado", "baja"].includes(unit.stockStatus) && (
              <SsccForm key={unit.id} unit={unit} changed={changed} />
            )}
          {canMove &&
            ["recepcion", "disponible", "cuarentena"].includes(
              unit.stockStatus,
            ) && (
              <PutawayForm
                key={unit.id + ":" + unit.rowVersion}
                unit={unit}
                changed={changed}
              />
            )}
          {canMove &&
            ["recepcion", "disponible"].includes(unit.stockStatus) &&
            Number(unit.quantity) >
              (["PAL", "CAJ", "UND"].includes(unit.uom) ? 1 : 0.0001) && (
              <SplitForm key={unit.id} unit={unit} changed={changed} />
            )}
        </article>
      ) : (
        <p className="rounded-xl border border-dashed p-5 text-sm">
          Selecciona una unidad para consultar su ubicación.
        </p>
      )}
    </div>
  );
}

export function WarehouseReceiving() {
  const { profile } = usePurchasingScope();
  const agd = profile.memberships.some(
    (m) =>
      m.organizationId === profile.active?.organizationId && m.kind === "agd",
  );
  const canCount = agd && profile.permissions.includes("wms.receipt.count");
  const canSeeStock = agd && profile.permissions.includes("wms.stock.read");
  const canPick = agd && profile.permissions.includes("wms.outbound.execute");
  const canCycle =
    canSeeStock &&
    (profile.permissions.includes("wms.count.manage") ||
      profile.permissions.includes("wms.count.execute"));
  const canAdjust =
    canSeeStock &&
    (profile.permissions.includes("wms.adjustment.request") ||
      profile.permissions.includes("wms.adjustment.approve"));
  const [view, setView] = useState<
    "conteos" | "ubicaciones" | "kardex" | "ciclicos" | "ajustes" | "picking"
  >(canCount ? "conteos" : "ubicaciones");
  if (!canCount && !canSeeStock && !canPick)
    return <p>Tu rol no tiene acceso a la operación de almacén.</p>;
  return (
    <section className="grid gap-5">
      <ModuleTitle>Operación de almacén</ModuleTitle>
      <nav className="flex flex-wrap gap-2" aria-label="Operación de almacén">
        {canCount && (
          <Button
            variant={view === "conteos" ? "default" : "outline"}
            aria-pressed={view === "conteos"}
            onClick={() => setView("conteos")}
          >
            Conteos
          </Button>
        )}
        {canSeeStock && (
          <Button
            variant={view === "ubicaciones" ? "default" : "outline"}
            aria-pressed={view === "ubicaciones"}
            onClick={() => setView("ubicaciones")}
          >
            Ubicaciones y cuarentena
          </Button>
        )}
        {canCycle && (
          <Button
            variant={view === "ciclicos" ? "default" : "outline"}
            aria-pressed={view === "ciclicos"}
            onClick={() => setView("ciclicos")}
          >
            Conteo cíclico
          </Button>
        )}
        {canAdjust && (
          <Button
            variant={view === "ajustes" ? "default" : "outline"}
            aria-pressed={view === "ajustes"}
            onClick={() => setView("ajustes")}
          >
            Ajustes
          </Button>
        )}
        {canPick && (
          <Button
            variant={view === "picking" ? "default" : "outline"}
            aria-pressed={view === "picking"}
            onClick={() => setView("picking")}
          >
            Picking
          </Button>
        )}
        {canSeeStock && (
          <Button
            variant={view === "kardex" ? "default" : "outline"}
            aria-pressed={view === "kardex"}
            onClick={() => setView("kardex")}
          >
            Kardex
          </Button>
        )}
      </nav>
      {view === "conteos" && canCount && <BlindQueue />}
      {view === "ubicaciones" && canSeeStock && <UnitBoard />}
      {view === "kardex" && canSeeStock && <Kardex />}
      {view === "ciclicos" && canCycle && <CycleCounts />}
      {view === "ajustes" && canAdjust && <Adjustments />}
      {view === "picking" && canPick && <Picking />}
    </section>
  );
}
