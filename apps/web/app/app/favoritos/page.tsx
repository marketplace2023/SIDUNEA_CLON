"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { api } from "@/lib/api/client";
import { FormError, statusText } from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";

export default function FavoritesPage() {
  const me = useWorkspace();
  const query = useQuery({
    queryKey: [
      me.active?.organizationId ?? null,
      me.active?.recintoId ?? null,
      "favorites",
      me.user.id,
    ],
    queryFn: ({ signal }) =>
      api("/v1/market/favorites", {
        schema: z.array(z.object({ slug: z.string(), title: z.string() })),
        signal,
      }),
  });
  return (
    <section className="space-y-4">
      <ModuleTitle>Favoritos</ModuleTitle>
      <Link href="/buscar" className="text-sm text-blue-700 underline">
        Explorar servicios
      </Link>
      {query.isPending && <p role="status">Cargando favoritos…</p>}
      <FormError error={query.error ? statusText(query.error) : ""} />
      {query.data?.length === 0 && <p>Todavía no has guardado servicios.</p>}
      <ul className="divide-y rounded-xl border [&:empty]:hidden">
        {query.data?.map((item) => (
          <li key={item.slug} className="p-4">
            <Link
              href={`/servicios/${item.slug}`}
              className="font-medium underline"
            >
              {item.title}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
