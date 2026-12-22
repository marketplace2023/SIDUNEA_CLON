"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  listing,
  listingBody,
  sellerBody,
  sellerProfile,
  type listingStatus,
} from "@repo/contracts/market/catalog";
import { pageOf } from "@repo/contracts/common/page";
import { recintoResult } from "@repo/contracts/identity/recintos";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
  value,
} from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";
import { api } from "@/lib/api/client";
import { useCategories } from "./catalog";
import { PriceEditor, PriceFields, priceForm, SlotEditor } from "./terms";

type Listing = z.output<typeof listing>;
type Profile = z.output<typeof sellerProfile>;
export const listingLabels: Record<z.output<typeof listingStatus>, string> = {
  borrador: "Borrador",
  en_moderacion: "En moderación",
  publicada: "Publicada",
  rechazada: "Observada",
  suspendida: "Suspendida",
};

function parsedError(error: z.ZodError) {
  return error.issues[0]?.message ?? "Revisa los datos del formulario.";
}
function TextArea({
  name,
  label,
  initial,
}: {
  name: string;
  label: string;
  initial?: string;
}) {
  return (
    <label className="grid gap-1 text-sm">
      {label}
      <textarea
        className={inputStyle}
        name={name}
        defaultValue={initial}
        required
        minLength={10}
        maxLength={4000}
        rows={4}
      />
    </label>
  );
}
function ProfileEditor({
  profile,
  refresh,
}: {
  profile: Profile | null;
  refresh: () => Promise<unknown>;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input = sellerBody.safeParse({
      slug: value(data, "slug"),
      headline: value(data, "headline"),
      description: value(data, "description"),
      coverage: value(data, "coverage")
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean),
    });
    if (!input.success) {
      setError(parsedError(input.error));
      return;
    }
    setError("");
    setBusy(true);
    try {
      await api("/v1/market/seller-profile", {
        schema: sellerProfile,
        method: profile ? "PATCH" : "POST",
        ifMatch: profile?.rowVersion,
        body: input.data,
      });
      await refresh();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="grid gap-3">
      <Field
        name="headline"
        label="Nombre público del prestador"
        defaultValue={profile?.headline}
        required
        maxLength={160}
      />
      <Field
        name="slug"
        label="Identificador público del prestador"
        defaultValue={profile?.slug}
        required
        pattern="[a-z0-9]+(-[a-z0-9]+)*"
        maxLength={100}
      />
      <TextArea
        name="description"
        label="Descripción del prestador"
        initial={profile?.description}
      />
      <Field
        name="coverage"
        label="Cobertura (lugares separados por comas)"
        defaultValue={profile?.coverage.join(", ")}
        required
      />
      <FormError error={error} />
      <Button type="submit" disabled={busy}>
        {profile ? "Actualizar perfil" : "Crear perfil de prestador"}
      </Button>
    </form>
  );
}
type Unit = { code: string; name: string };
function ListingEditor({
  existing,
  refresh,
  units,
  sites,
  canPrice,
}: {
  existing?: Listing;
  refresh: () => Promise<unknown>;
  units: Unit[];
  sites: z.output<typeof recintoResult>[];
  canPrice: boolean;
}) {
  const me = useWorkspace();
  const categories = useCategories();
  const [mode, setMode] = useState(existing?.mode ?? "tarifa");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    const tip =
      canPrice && !existing && mode === "tarifa" && value(data, "amount")
        ? priceForm(data)
        : undefined;
    const input = listingBody.safeParse({
      slug: value(data, "slug"),
      title: value(data, "title"),
      description: value(data, "description"),
      categoryId: value(data, "category"),
      recintoId: value(data, "site") || null,
      mode,
      kind: value(data, "kind"),
      uomCode: value(data, "unit"),
      tariff: tip,
    });
    if (!input.success) {
      setError(parsedError(input.error));
      return;
    }
    setError("");
    setBusy(true);
    try {
      await api(
        existing ? `/v1/market/listings/${existing.id}` : "/v1/market/listings",
        {
          schema: listing,
          method: existing ? "PATCH" : "POST",
          ifMatch: existing?.rowVersion,
          body: input.data,
        },
      );
      if (!existing) {
        form.reset();
        setMode("tarifa");
      }
      await refresh();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      <Field
        name="title"
        label="Título de la publicación"
        defaultValue={existing?.title}
        required
        maxLength={160}
      />
      <Field
        name="slug"
        label="Identificador público del servicio"
        defaultValue={existing?.slug}
        required
        pattern="[a-z0-9]+(-[a-z0-9]+)*"
        maxLength={100}
      />
      <div className="sm:col-span-2">
        <TextArea
          name="description"
          label="Descripción del servicio"
          initial={existing?.description}
        />
      </div>
      <label className="grid gap-1 text-sm">
        Categoría{" "}
        <select
          name="category"
          className={inputStyle}
          defaultValue={existing?.category.id ?? ""}
          required
        >
          <option value="">Selecciona una categoría</option>
          {categories.data?.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Modalidad{" "}
        <select
          name="mode"
          className={inputStyle}
          value={mode}
          onChange={(event) => setMode(event.target.value as Listing["mode"])}
        >
          <option value="tarifa">Tarifa publicada</option>
          <option value="cotizacion">Precio por cotización</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Tipo{" "}
        <select
          name="kind"
          className={inputStyle}
          defaultValue={existing?.kind ?? "servicio"}
        >
          <option value="servicio">Servicio</option>
          <option value="producto">Producto</option>
          <option value="curso">Curso</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Unidad{" "}
        <select
          name="unit"
          className={inputStyle}
          defaultValue={existing?.uomCode ?? "UND"}
          required
        >
          {units.map((item) => (
            <option key={item.code} value={item.code}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Recinto{" "}
        <select
          name="site"
          className={inputStyle}
          defaultValue={existing?.recintoId ?? me.active?.recintoId ?? ""}
        >
          {!me.active?.recintoId && <option value="">Toda la empresa</option>}
          {sites
            .filter((item) => item.active || item.id === existing?.recintoId)
            .map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
        </select>
      </label>
      {canPrice && mode === "tarifa" && !existing && (
        <fieldset className="grid gap-3 rounded-lg border p-3 sm:col-span-2 sm:grid-cols-3">
          <legend className="px-2 text-sm font-medium">Tarifa inicial</legend>
          <PriceFields optional />
        </fieldset>
      )}
      <div className="sm:col-span-2">
        <FormError
          error={
            error || (categories.error ? statusText(categories.error) : "")
          }
        />
      </div>
      <Button type="submit" disabled={busy || !categories.data}>
        {existing ? "Guardar cambios" : "Crear borrador"}
      </Button>
    </form>
  );
}

export function SellerWorkspace() {
  const me = useWorkspace();
  const scope = [
    me.active?.organizationId ?? null,
    me.active?.recintoId ?? null,
  ];
  const canProfile = me.permissions.includes("market.seller.manage");
  const canManage = me.permissions.includes("market.listing.manage");
  const canPrice = me.permissions.includes("market.price.manage");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string>();
  const [cursor, setCursor] = useState<string>();
  const allowed = !!me.active && (canProfile || canManage);
  const profile = useQuery({
    queryKey: [...scope, "market-own-profile"],
    enabled: allowed,
    queryFn: async ({ signal }) =>
      (
        await api("/v1/market/seller-profile", {
          schema: z.object({ profile: sellerProfile.nullable() }),
          signal,
        })
      ).profile,
  });
  const records = useQuery({
    queryKey: [...scope, "market-own-listings", cursor],
    enabled: canManage,
    queryFn: ({ signal }) =>
      api(
        cursor ? `/v1/market/listings?cursor=${cursor}` : "/v1/market/listings",
        { schema: pageOf(listing), signal },
      ),
  });
  const units = useQuery({
    queryKey: [...scope, "units"],
    enabled: canManage,
    queryFn: ({ signal }) =>
      api("/v1/catalogs/uom", {
        schema: z.array(z.object({ code: z.string(), name: z.string() })),
        signal,
      }),
  });
  const sites = useQuery({
    queryKey: [...scope, "recintos"],
    enabled: canManage,
    queryFn: ({ signal }) =>
      api("/v1/recintos", { schema: z.array(recintoResult), signal }),
  });
  async function change(
    item: Listing,
    action: "submit" | "suspend" | "resume",
    reason?: string,
  ) {
    setBusy(item.id);
    setError("");
    try {
      await api(`/v1/market/listings/${item.id}/${action}`, {
        method: "POST",
        schema: listing,
        ifMatch: item.rowVersion,
        ...(reason ? { body: { reason } } : {}),
      });
      await records.refetch();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(undefined);
    }
  }
  const draftProps = {
    refresh: records.refetch,
    units: units.data ?? [],
    sites: sites.data ?? [],
    canPrice,
  };
  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <ModuleTitle>Publicaciones del prestador</ModuleTitle>
        <Link href="/buscar" className="text-sm text-blue-700 underline">
          Ver catálogo público
        </Link>
      </header>
      {!allowed ? (
        <p>Selecciona una empresa con acceso a publicaciones.</p>
      ) : (
        <>
          {profile.isPending && <p role="status">Cargando perfil…</p>}
          <FormError
            error={
              error ||
              (profile.error
                ? statusText(profile.error)
                : records.error
                  ? statusText(records.error)
                  : "")
            }
          />
          {canProfile && profile.data !== undefined && (
            <section className="max-w-3xl space-y-4 rounded-xl border p-5">
              <h2 className="font-semibold">Perfil público</h2>
              <ProfileEditor
                key={profile.data?.rowVersion ?? 0}
                profile={profile.data}
                refresh={profile.refetch}
              />
            </section>
          )}
          {canManage && !profile.isPending && !profile.data && (
            <p>
              La empresa necesita un perfil de prestador antes de crear
              publicaciones.
            </p>
          )}
          {canManage && profile.data && (
            <>
              <section className="space-y-4 rounded-xl border p-5">
                <h2 className="font-semibold">Nueva publicación</h2>
                <ListingEditor {...draftProps} />
              </section>
              {records.isPending && (
                <p role="status">Cargando publicaciones…</p>
              )}
              {records.data?.items.length === 0 && (
                <p>Todavía no hay publicaciones.</p>
              )}
              {records.data?.items.map((item) => (
                <article
                  key={item.id}
                  className="space-y-4 rounded-xl border p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold">{item.title}</h2>
                      <p className="text-sm text-muted-foreground">
                        {listingLabels[item.status]} · {item.category.name}
                      </p>
                    </div>
                    {item.status === "publicada" && (
                      <Link
                        href={`/servicios/${item.slug}`}
                        className="text-sm text-blue-700 underline"
                      >
                        Abrir ficha pública
                      </Link>
                    )}
                  </div>
                  {item.moderationReason && (
                    <p className="rounded-lg bg-muted p-3 text-sm">
                      {item.moderationReason}
                    </p>
                  )}
                  {(item.status === "borrador" ||
                    item.status === "rechazada") && (
                    <>
                      <details>
                        <summary className="mb-3 cursor-pointer text-sm font-medium underline">
                          Editar publicación
                        </summary>
                        <ListingEditor
                          key={item.rowVersion}
                          existing={item}
                          {...draftProps}
                        />
                      </details>
                      <Button
                        disabled={busy === item.id}
                        onClick={() => void change(item, "submit")}
                      >
                        Enviar a moderación
                      </Button>
                    </>
                  )}
                  {item.status === "publicada" && (
                    <form
                      className="flex flex-wrap items-end gap-3"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void change(
                          item,
                          "suspend",
                          value(new FormData(event.currentTarget), "reason"),
                        );
                      }}
                    >
                      <Field
                        name="reason"
                        label="Motivo de suspensión"
                        required
                        minLength={3}
                        maxLength={1000}
                      />
                      <Button
                        type="submit"
                        variant="outline"
                        disabled={busy === item.id}
                      >
                        Suspender publicación
                      </Button>
                    </form>
                  )}
                  {item.status === "suspendida" && item.canResume && (
                    <Button
                      disabled={busy === item.id}
                      onClick={() => void change(item, "resume")}
                    >
                      Reactivar publicación
                    </Button>
                  )}
                  {canPrice && item.mode === "tarifa" && (
                    <PriceEditor item={item} refresh={records.refetch} />
                  )}
                  {canPrice && (
                    <SlotEditor item={item} refresh={records.refetch} />
                  )}
                </article>
              ))}
              <div className="flex gap-3">
                {cursor && (
                  <Button
                    variant="outline"
                    onClick={() => setCursor(undefined)}
                  >
                    Volver al inicio
                  </Button>
                )}
                {records.data?.nextCursor && (
                  <Button
                    variant="outline"
                    onClick={() =>
                      setCursor(records.data?.nextCursor ?? undefined)
                    }
                  >
                    Siguiente página
                  </Button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
