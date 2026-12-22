"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { pageOf } from "@repo/contracts/common/page";
import {
  articleDraft,
  articleEdit,
  articleRecord,
  helpStage,
  type helpStatus,
} from "@repo/contracts/ops/support";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import { api } from "@/lib/api/client";
import {
  articleStates,
  Pagination,
  QueryFeedback,
  Select,
  TextArea,
  useSupportScope,
} from "./support-ui";

type Article = z.output<typeof articleRecord>;
type Status = z.output<typeof helpStatus>;

function ArticleForm({
  item,
  onSave,
}: {
  item: Article | undefined;
  onSave: (item: Article) => Promise<void>;
}) {
  const save = useMutation({
    mutationFn: ({ form, status }: { form: FormData; status?: Status }) => {
      const input = {
        title: value(form, "title"),
        category: value(form, "category"),
        stage: value(form, "stage"),
        body: value(form, "body"),
      };
      return item
        ? api(`/v1/help-articles/${item.slug}`, {
            method: "PATCH",
            schema: articleRecord,
            ifMatch: item.rowVersion,
            body: articleEdit.parse({
              ...input,
              ...(status ? { status } : {}),
            }),
          })
        : api("/v1/help-articles", {
            method: "POST",
            schema: articleRecord,
            body: articleDraft.parse({ ...input, slug: value(form, "slug") }),
          });
    },
    onSuccess: onSave,
  });
  return (
    <form
      className="grid gap-4 rounded-xl border bg-card p-5"
      onSubmit={(event) => {
        event.preventDefault();
        const button = (event.nativeEvent as SubmitEvent)
          .submitter as HTMLButtonElement | null;
        save.mutate({
          form: new FormData(event.currentTarget),
          status: (button?.value || undefined) as Status | undefined,
        });
      }}
    >
      <header className="space-y-1">
        <h2 className="text-lg font-semibold">
          {item ? "Editar artículo" : "Nuevo artículo"}
        </h2>
        {item && (
          <p className="text-sm text-muted-foreground">
            /{item.slug} · {articleStates[item.status]}
          </p>
        )}
      </header>
      <Field
        label="Título"
        name="title"
        defaultValue={item?.title}
        minLength={3}
        maxLength={150}
        required
      />
      {!item && (
        <Field
          label="Identificador del enlace"
          name="slug"
          placeholder="ejemplo-de-articulo"
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          title="Usa letras minúsculas, números y guiones"
          minLength={2}
          maxLength={100}
          required
        />
      )}
      <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
        <Field
          label="Categoría"
          name="category"
          defaultValue={item?.category}
          minLength={3}
          maxLength={150}
          required
        />
        <Select
          label="Etapa"
          name="stage"
          options={Object.fromEntries(
            helpStage.options.map((item) => [item, item]),
          )}
          defaultValue={item?.stage ?? "E2"}
        />
      </div>
      <TextArea
        label="Contenido"
        name="body"
        rows={10}
        defaultValue={item?.body}
        minLength={10}
        maxLength={24000}
        required
      />
      <FormError error={save.error ? statusText(save.error) : ""} />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          variant={item && item.status !== "publicado" ? "outline" : "default"}
          disabled={save.isPending}
        >
          {item ? "Guardar cambios" : "Guardar borrador"}
        </Button>
        {item && item.status !== "publicado" && (
          <Button type="submit" value="publicado" disabled={save.isPending}>
            Publicar artículo
          </Button>
        )}
        {item?.status === "publicado" && (
          <>
            <Button
              type="submit"
              value="retirado"
              variant="outline"
              disabled={save.isPending}
            >
              Retirar publicación
            </Button>
            <Link
              href={`/ayuda/${item.slug}`}
              className="ml-1 text-sm underline underline-offset-4"
            >
              Ver artículo público
            </Link>
          </>
        )}
      </div>
    </form>
  );
}

export function ArticleEditor() {
  const { scope, publish } = useSupportScope();
  const client = useQueryClient();
  const [status, setStatus] = useState("");
  const [cursor, setCursor] = useState<string>();
  const [selected, setSelected] = useState<Article>();
  const params = new URLSearchParams({ limit: "15" });
  if (status) params.set("status", status);
  if (cursor) params.set("cursor", cursor);
  const listKey = [...scope, "editorial-help"];
  const articles = useQuery({
    enabled: publish,
    queryKey: [...listKey, params.toString()],
    queryFn: ({ signal }) =>
      api(`/v1/platform/help-articles?${params}`, {
        schema: pageOf(articleRecord),
        signal,
      }),
  });
  if (!publish) return <p>Tu rol no tiene acceso a la edición de artículos.</p>;
  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <ModuleTitle>Artículos de ayuda</ModuleTitle>
        <Link href="/ayuda" className="text-sm underline underline-offset-4">
          Ver centro de ayuda
        </Link>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(250px,0.85fr)_minmax(0,1.5fr)]">
        <section
          aria-label="Artículos"
          className="grid gap-4 rounded-xl border p-4"
        >
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            onClick={() => setSelected(undefined)}
          >
            Nuevo artículo
          </Button>
          <Select
            label="Estado editorial"
            options={articleStates}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setCursor(undefined);
            }}
          >
            <option value="">Todos</option>
          </Select>
          <QueryFeedback
            pending={articles.isPending}
            error={articles.error}
            empty={articles.data?.items.length === 0}
          >
            No hay artículos en esta vista.
          </QueryFeedback>
          <ul className="divide-y">
            {articles.data?.items.map((item) => (
              <li key={item.slug}>
                <button
                  type="button"
                  aria-pressed={selected?.slug === item.slug}
                  onClick={() => setSelected(item)}
                  className={`w-full rounded-md p-3 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring ${selected?.slug === item.slug ? "bg-muted" : ""}`}
                >
                  <span className="block break-words text-sm font-medium">
                    {item.title}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {item.stage} · {articleStates[item.status]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Pagination
            cursor={cursor}
            next={articles.data?.nextCursor}
            change={setCursor}
          />
        </section>
        <ArticleForm
          key={selected ? selected.slug + ":" + selected.rowVersion : "draft"}
          item={selected}
          onSave={async (item) => {
            setSelected(item);
            await Promise.all([
              client.invalidateQueries({ queryKey: listKey }),
              client.invalidateQueries({ queryKey: ["public-help"] }),
              client.invalidateQueries({
                queryKey: ["public-help-article", item.slug],
              }),
            ]);
          }}
        />
      </div>
    </section>
  );
}
