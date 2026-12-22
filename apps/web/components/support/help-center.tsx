"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { pageOf } from "@repo/contracts/common/page";
import {
  articleSummary,
  helpStage,
  publicArticle,
} from "@repo/contracts/ops/support";
import { Button } from "@repo/ui/components/button";
import { Field } from "@/components/forms/fields";
import { api, ApiError } from "@/lib/api/client";
import { Pagination, QueryFeedback, Select } from "./support-ui";

export function HelpCenter() {
  const [term, setTerm] = useState("");
  const [stage, setStage] = useState("");
  const [cursor, setCursor] = useState<string>();
  const params = new URLSearchParams({ limit: "12" });
  if (term) params.set("q", term);
  if (stage) params.set("stage", stage);
  if (cursor) params.set("cursor", cursor);
  const articles = useQuery({
    queryKey: ["public-help", params.toString()],
    queryFn: ({ signal }) =>
      api(`/v1/help-articles?${params}`, {
        schema: pageOf(articleSummary),
        signal,
      }),
  });
  return (
    <main className="mx-auto max-w-6xl space-y-8 px-5 py-10 sm:py-14">
      <section className="space-y-5 rounded-2xl border bg-muted/55 p-6 sm:p-9">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Centro de ayuda
          </h1>
          <Link
            href="/app/soporte"
            className="text-sm font-medium underline underline-offset-4"
          >
            Abrir un ticket
          </Link>
        </div>
        <form
          role="search"
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            setTerm(
              String(new FormData(event.currentTarget).get("q") ?? "").trim(),
            );
            setCursor(undefined);
          }}
        >
          <div className="min-w-48 flex-1">
            <Field
              name="q"
              label="Buscar en la ayuda"
              type="search"
              maxLength={150}
            />
          </div>
          <Select
            label="Etapa"
            options={Object.fromEntries(
              helpStage.options.map((item) => [item, item]),
            )}
            value={stage}
            onChange={(event) => {
              setStage(event.target.value);
              setCursor(undefined);
            }}
          >
            <option value="">Todas</option>
          </Select>
          <Button type="submit">Buscar</Button>
        </form>
      </section>
      <section aria-label="Artículos de ayuda" className="space-y-4">
        <QueryFeedback
          pending={articles.isPending}
          error={articles.error}
          empty={articles.data?.items.length === 0}
        >
          {term || stage
            ? "No encontramos artículos con estos filtros."
            : "Aún no hay artículos publicados."}
        </QueryFeedback>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {articles.data?.items.map((item) => (
            <li key={item.slug} className="rounded-xl border bg-card p-5">
              <p className="break-words text-xs text-muted-foreground">
                {item.category} · {item.stage}
              </p>
              <h2 className="mt-2 break-words text-lg font-semibold">
                <Link className="hover:underline" href={`/ayuda/${item.slug}`}>
                  {item.title}
                </Link>
              </h2>
              <p className="mt-2 break-words text-sm leading-relaxed text-muted-foreground">
                {item.summary}
              </p>
            </li>
          ))}
        </ul>
        <Pagination
          cursor={cursor}
          next={articles.data?.nextCursor}
          change={setCursor}
        />
      </section>
    </main>
  );
}

export function HelpArticle({ slug }: { slug: string }) {
  const article = useQuery({
    queryKey: ["public-help-article", slug],
    queryFn: ({ signal }) =>
      api(`/v1/help-articles/${encodeURIComponent(slug)}`, {
        schema: publicArticle,
        signal,
      }),
    retry: (count, error) =>
      !(error instanceof ApiError && error.status === 404) && count < 2,
  });
  const item = article.data;
  const missing =
    article.error instanceof ApiError && article.error.status === 404;
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-5 py-10">
      <Link href="/ayuda" className="text-sm underline underline-offset-4">
        Volver al centro de ayuda
      </Link>
      {missing ? (
        <h1 className="text-3xl font-semibold">Artículo no disponible</h1>
      ) : (
        <QueryFeedback pending={article.isPending} error={article.error} />
      )}
      {item && !article.error && (
        <article className="space-y-6 rounded-xl border bg-card p-5 sm:p-8">
          <header className="space-y-2">
            <p className="break-words text-sm text-muted-foreground">
              {item.category} · {item.stage}
            </p>
            <h1 className="break-words text-3xl font-semibold tracking-tight">
              {item.title}
            </h1>
          </header>
          <div className="whitespace-pre-wrap break-words leading-relaxed">
            {item.body}
          </div>
          <footer className="border-t pt-5">
            <Link
              href="/app/soporte"
              className="text-sm font-medium underline underline-offset-4"
            >
              Abrir un ticket
            </Link>
          </footer>
        </article>
      )}
    </main>
  );
}
