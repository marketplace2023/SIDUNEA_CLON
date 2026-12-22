"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import {
  layout,
  location,
  locationEdit,
  locationInput,
  warehouse,
  warehouseInput,
  zone,
  zoneInput,
} from "@repo/contracts/agd/setup";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import { Select } from "@/components/support/support-ui";
import {
  QueryFeedback,
  usePurchasingScope,
} from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";

const zoneLabels = {
  recepcion: "Recepción",
  almacenaje: "Almacenaje",
  cuarentena: "Cuarentena",
  preparacion: "Preparación",
  despacho: "Despacho",
};
type Location = z.output<typeof location>;

function LocationForm({
  zoneId,
  item,
  refresh,
}: {
  zoneId: string;
  item?: Location;
  refresh: () => Promise<unknown>;
}) {
  const save = useMutation({
    mutationFn: ({
      data: form,
    }: {
      data: FormData;
      element: HTMLFormElement;
    }) => {
      const input = locationEdit.parse({
        maxHandlingUnits: Number(value(form, "units")),
        maxWeightKg: value(form, "weight") || null,
        blockedReason: value(form, "block").trim() || null,
      });
      return item
        ? api(`/v1/wms/locations/${item.id}`, {
            method: "PATCH",
            body: input,
            ifMatch: item.rowVersion,
            schema: location,
          })
        : api("/v1/wms/locations", {
            method: "POST",
            body: locationInput.parse({
              ...input,
              zoneId,
              code: value(form, "code"),
            }),
            schema: location,
          });
    },
    onSuccess: async (_, form) => {
      const node = form.element;
      if (!item) node.reset();
      await refresh();
    },
  });
  return (
    <form
      className="grid gap-3 rounded-lg bg-muted/50 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        const element = event.currentTarget;
        save.mutate({ data: new FormData(element), element });
      }}
    >
      {!item && (
        <Field
          name="code"
          label="Código de ubicación"
          required
          maxLength={40}
          pattern={"[A-Za-z0-9_\\-]+"}
        />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          name="units"
          label="Máximo de unidades de manejo"
          type="number"
          required
          min={1}
          max={1000000}
          defaultValue={item?.maxHandlingUnits}
        />
        <Field
          name="weight"
          label="Peso máximo (kg)"
          type="number"
          min="0.0001"
          step="0.0001"
          defaultValue={item?.maxWeightKg ?? ""}
        />
      </div>
      <Field
        name="block"
        label="Motivo de bloqueo"
        minLength={3}
        maxLength={600}
        defaultValue={item?.blockedReason ?? ""}
      />
      <FormError error={save.error ? statusText(save.error) : ""} />
      <Button
        type="submit"
        variant="outline"
        disabled={save.isPending}
        className="justify-self-start"
      >
        {item ? "Guardar ubicación" : "Crear ubicación"}
      </Button>
    </form>
  );
}

function ZoneForm({
  warehouseId,
  refresh,
}: {
  warehouseId: string;
  refresh: () => Promise<unknown>;
}) {
  const save = useMutation({
    mutationFn: ({ data }: { data: FormData; element: HTMLFormElement }) =>
      api("/v1/wms/zones", {
        method: "POST",
        schema: zone,
        body: zoneInput.parse({
          warehouseId,
          code: value(data, "code"),
          kind: value(data, "kind"),
        }),
      }),
    onSuccess: async (_, form) => {
      form.element.reset();
      await refresh();
    },
  });
  return (
    <form
      className="grid items-end gap-3 rounded-lg border p-4 sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={(event) => {
        event.preventDefault();
        const element = event.currentTarget;
        save.mutate({ data: new FormData(element), element });
      }}
    >
      <Field
        name="code"
        label="Código de zona"
        required
        maxLength={40}
        pattern={"[A-Za-z0-9_\\-]+"}
      />
      <Select name="kind" label="Tipo de zona" options={zoneLabels} />
      <Button type="submit" variant="outline" disabled={save.isPending}>
        Crear zona
      </Button>
      {save.error && (
        <div className="sm:col-span-3">
          <FormError error={statusText(save.error)} />
        </div>
      )}
    </form>
  );
}

function WarehouseForm({
  facilities,
  refresh,
}: {
  facilities: Record<string, string>;
  refresh: () => Promise<unknown>;
}) {
  const save = useMutation({
    mutationFn: ({ data }: { data: FormData; element: HTMLFormElement }) =>
      api("/v1/wms/warehouses", {
        method: "POST",
        schema: warehouse,
        body: warehouseInput.parse({
          recintoId: value(data, "recinto"),
          code: value(data, "code"),
          name: value(data, "name"),
        }),
      }),
    onSuccess: async (_, form) => {
      form.element.reset();
      await refresh();
    },
  });
  return (
    <form
      className="grid items-end gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_1fr_1fr_auto]"
      onSubmit={(event) => {
        event.preventDefault();
        const element = event.currentTarget;
        save.mutate({ data: new FormData(element), element });
      }}
    >
      <Select name="recinto" label="Recinto" required options={facilities}>
        <option value="">Selecciona un recinto</option>
      </Select>
      <Field
        name="code"
        label="Código de almacén"
        required
        maxLength={40}
        pattern={"[A-Za-z0-9_\\-]+"}
      />
      <Field
        name="name"
        label="Nombre del almacén"
        required
        minLength={2}
        maxLength={150}
      />
      <Button type="submit" disabled={save.isPending}>
        Crear almacén
      </Button>
      {save.error && (
        <div className="sm:col-span-4">
          <FormError error={statusText(save.error)} />
        </div>
      )}
    </form>
  );
}

export function LayoutWorkspace() {
  const { scope, profile } = usePurchasingScope();
  const client = useQueryClient();
  const belongsToAgd = profile.memberships.some(
    (m) =>
      m.organizationId === profile.active?.organizationId && m.kind === "agd",
  );
  const allowed =
    belongsToAgd && profile.permissions.includes("wms.stock.read");
  const configure = profile.permissions.includes("wms.layout.manage");
  const key = [...scope, "warehouse-layout"];
  const query = useQuery({
    enabled: allowed,
    queryKey: key,
    queryFn: ({ signal }) => api("/v1/wms/layout", { schema: layout, signal }),
  });
  const refresh = () => client.invalidateQueries({ queryKey: key });
  if (!allowed) return <p>Tu rol no tiene acceso al mapa de almacenes.</p>;
  const facilities = Object.fromEntries(
    (query.data?.facilities ?? []).map((site) => [site.id, site.name]),
  );
  return (
    <section className="grid gap-5">
      <ModuleTitle>Almacenes y ubicaciones</ModuleTitle>
      {configure && Object.keys(facilities).length > 0 && (
        <WarehouseForm facilities={facilities} refresh={refresh} />
      )}
      <QueryFeedback
        pending={query.isPending}
        error={query.error}
        empty={query.data?.warehouses.length === 0}
      >
        Todavía no hay almacenes configurados en este contexto.
      </QueryFeedback>
      {query.data?.warehouses.map((warehouse) => (
        <article
          key={warehouse.id}
          className="grid gap-4 rounded-xl border bg-card p-5"
        >
          <header>
            <p className="text-sm text-muted-foreground">
              {facilities[warehouse.recintoId] ?? "Recinto inactivo"} ·{" "}
              {warehouse.code}
            </p>
            <h2 className="text-xl font-semibold">{warehouse.name}</h2>
          </header>
          <div className="grid gap-4 lg:grid-cols-2">
            {warehouse.zones.map((zone) => (
              <section
                key={zone.id}
                className="grid content-start gap-3 rounded-lg border p-4"
              >
                <h3 className="font-semibold">
                  {zone.code} · {zoneLabels[zone.kind]}
                </h3>
                <ul className="divide-y">
                  {zone.locations.map((item) => (
                    <li key={item.id} className="grid gap-2 py-3 text-sm">
                      <div className="flex flex-wrap justify-between gap-2">
                        <p className="font-medium">{item.code}</p>
                        <p>
                          {item.maxHandlingUnits} unidades
                          {item.maxWeightKg ? ` · ${item.maxWeightKg} kg` : ""}
                        </p>
                      </div>
                      {item.blockedReason && (
                        <p className="rounded-md bg-amber-500/15 p-2">
                          Bloqueada · {item.blockedReason}
                        </p>
                      )}
                      {configure && (
                        <details>
                          <summary className="cursor-pointer underline underline-offset-4">
                            Editar ubicación {item.code}
                          </summary>
                          <div className="mt-2">
                            <LocationForm
                              key={item.rowVersion}
                              zoneId={zone.id}
                              item={item}
                              refresh={refresh}
                            />
                          </div>
                        </details>
                      )}
                    </li>
                  ))}
                </ul>
                {configure && (
                  <details>
                    <summary className="cursor-pointer text-sm underline underline-offset-4">
                      Agregar ubicación en {zone.code}
                    </summary>
                    <div className="mt-2">
                      <LocationForm zoneId={zone.id} refresh={refresh} />
                    </div>
                  </details>
                )}
              </section>
            ))}
          </div>
          {configure && (
            <ZoneForm warehouseId={warehouse.id} refresh={refresh} />
          )}
        </article>
      ))}
    </section>
  );
}
