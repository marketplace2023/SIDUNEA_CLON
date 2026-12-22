"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import { ErpWorkspace } from "@/components/erp/workspace";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  category,
  categoryBody,
  listing,
  moderateBody,
} from "@repo/contracts/market/catalog";
import { pageOf } from "@repo/contracts/common/page";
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
import {
  chargeNames,
  displayAmount,
  useCategories,
} from "@/components/market/catalog";
import { listingLabels } from "@/components/market/seller-workspace";

function CategoryForm({
  item,
  refresh,
}: {
  item?: z.output<typeof category>;
  refresh: () => Promise<unknown>;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    const body = categoryBody.safeParse({
      name: value(data, "name"),
      slug: value(data, "slug"),
      engine: value(data, "engine"),
      sort: Number(value(data, "sort")),
    });
    if (!body.success) {
      setError("Revisa el nombre, el identificador y el orden.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(
        item ? `/v1/market/categories/${item.id}` : "/v1/market/categories",
        {
          method: item ? "PATCH" : "POST",
          schema: category,
          ifMatch: item?.rowVersion,
          body: body.data,
        },
      );
      if (!item) form.reset();
      await refresh();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="grid items-end gap-3 py-3 sm:grid-cols-2 lg:grid-cols-4"
      onSubmit={save}
    >
      <Field
        label="Nombre de categoría"
        name="name"
        required
        defaultValue={item?.name}
        maxLength={160}
      />
      <Field
        label="Identificador de categoría"
        name="slug"
        required
        defaultValue={item?.slug}
        maxLength={100}
      />
      <label className="grid gap-1 text-sm">
        Motor
        <select
          name="engine"
          className={inputStyle}
          defaultValue={item?.engine ?? "externo"}
        >
          <option value="externo">Externo</option>
          <option value="agd">AGD</option>
          <option value="wms">WMS</option>
          <option value="tos">Terminal</option>
          <option value="lms">Formación</option>
          <option value="customs">Aduana</option>
          <option value="fiscal">Fiscal</option>
        </select>
      </label>
      <Field
        label="Orden"
        name="sort"
        type="number"
        min={0}
        max={1000}
        defaultValue={item?.sort ?? 0}
        required
      />
      <Button type="submit" variant="outline" disabled={busy}>
        {item ? "Guardar categoría" : "Crear categoría"}
      </Button>
      <div className="sm:col-span-2">
        <FormError error={error} />
      </div>
    </form>
  );
}

export default function Moderation() {
  const profile = useWorkspace();
  const allowed =
    profile.permissions.includes("market.listing.moderate") &&
    profile.memberships.some(
      (item) =>
        item.kind === "plataforma" &&
        item.organizationId === profile.active?.organizationId,
    );
  const categories = useCategories();
  const [status, setStatus] = useState("en_moderacion");
  const [cursor, setCursor] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState("");
  const qs = new URLSearchParams({ status, ...(cursor ? { cursor } : {}) });
  const queue = useQuery({
    queryKey: [
      profile.active?.organizationId ?? null,
      profile.active?.recintoId ?? null,
      "market-moderation",
      status,
      cursor,
    ],
    enabled: allowed,
    queryFn: ({ signal }) =>
      api(`/v1/market/moderation?${qs}`, { schema: pageOf(listing), signal }),
  });
  async function decide(
    event: FormEvent<HTMLFormElement>,
    item: z.output<typeof listing>,
  ) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement | null;
    const reason = value(new FormData(event.currentTarget), "reason").trim();
    const data = moderateBody.safeParse({
      action: submitter?.value ?? "approve",
      ...(reason ? { reason } : {}),
    });
    if (!data.success) {
      setError("Indica el motivo de la decisión.");
      return;
    }
    setBusy(item.id);
    setError("");
    try {
      await api(`/v1/market/listings/${item.id}/moderate`, {
        method: "POST",
        schema: listing,
        ifMatch: item.rowVersion,
        body: data.data,
      });
      await queue.refetch();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <section className="space-y-5">
      <ModuleTitle>Moderación del catálogo</ModuleTitle>
      {allowed && <ErpWorkspace mode="moderacion" />}
      {!allowed ? (
        <p>Tu cuenta no tiene permiso para moderar publicaciones.</p>
      ) : (
        <>
          <label className="grid max-w-xs gap-1 text-sm">
            Estado de publicaciones
            <select
              className={inputStyle}
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setCursor(undefined);
              }}
            >
              <option value="en_moderacion">En moderación</option>
              <option value="publicada">Publicadas</option>
              <option value="rechazada">Observadas</option>
              <option value="suspendida">Suspendidas</option>
            </select>
          </label>
          <FormError
            error={error || (queue.error ? statusText(queue.error) : "")}
          />
          {queue.isPending && <p role="status">Cargando publicaciones…</p>}
          {queue.data?.items.length === 0 && (
            <p>No hay publicaciones en este estado.</p>
          )}
          {queue.data?.items.map((item) => (
            <article key={item.id} className="space-y-3 rounded-xl border p-5">
              <h2 className="text-lg font-semibold">{item.title}</h2>
              <p>
                {item.seller.headline} · {item.category.name} ·{" "}
                {listingLabels[item.status]}
              </p>
              <p className="max-w-3xl whitespace-pre-line break-words text-sm text-muted-foreground">
                {item.description}
              </p>
              {item.moderationReason && (
                <p className="rounded-lg bg-muted p-3 text-sm">
                  {item.moderationReason}
                </p>
              )}
              <ul className="space-y-1 text-sm">
                {item.tariffs
                  .filter((term) => term.status === "vigente")
                  .map((term) => (
                    <li key={term.id}>
                      {displayAmount(term.amount)} {term.currency}{" "}
                      {chargeNames[term.chargeBasis]} · Desde {term.validFrom}
                    </li>
                  ))}
              </ul>
              {item.status === "publicada" && (
                <Link
                  href={`/servicios/${item.slug}`}
                  className="text-sm underline"
                >
                  Ver ficha pública
                </Link>
              )}
              {(item.status === "en_moderacion" ||
                item.status === "publicada" ||
                (item.status === "suspendida" && item.canResume)) && (
                <form
                  onSubmit={(event) => void decide(event, item)}
                  className="space-y-2 pt-2"
                >
                  {item.status !== "suspendida" && (
                    <Field
                      label="Motivo de la decisión"
                      name="reason"
                      maxLength={1000}
                    />
                  )}
                  <div className="flex flex-wrap gap-2">
                    {item.status === "en_moderacion" && (
                      <>
                        <Button
                          type="submit"
                          value="approve"
                          disabled={busy === item.id}
                        >
                          Aprobar y publicar
                        </Button>
                        <Button
                          type="submit"
                          value="reject"
                          disabled={busy === item.id}
                          variant="outline"
                        >
                          Observar publicación
                        </Button>
                      </>
                    )}
                    {item.status === "publicada" && (
                      <Button
                        type="submit"
                        value="suspend"
                        disabled={busy === item.id}
                        variant="outline"
                      >
                        Suspender publicación
                      </Button>
                    )}
                    {item.status === "suspendida" && item.canResume && (
                      <Button
                        type="submit"
                        value="resume"
                        disabled={busy === item.id}
                      >
                        Reactivar publicación
                      </Button>
                    )}
                  </div>
                </form>
              )}
            </article>
          ))}
          <div className="flex flex-wrap gap-2">
            {cursor && (
              <Button variant="outline" onClick={() => setCursor(undefined)}>
                Volver al inicio
              </Button>
            )}
            {queue.data?.nextCursor && (
              <Button
                variant="outline"
                onClick={() => setCursor(queue.data?.nextCursor ?? undefined)}
              >
                Siguiente página
              </Button>
            )}
          </div>
          <details className="space-y-4 rounded-xl border p-5">
            <summary className="cursor-pointer font-semibold">
              Categorías
            </summary>
            <CategoryForm refresh={categories.refetch} />
            {categories.data?.map((item) => (
              <details key={item.id} className="border-t pt-2">
                <summary className="cursor-pointer text-sm">
                  {item.name}
                </summary>
                <CategoryForm
                  key={item.rowVersion}
                  item={item}
                  refresh={categories.refetch}
                />
              </details>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
