"use client";
import type { ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { saved } from "@repo/contracts/ops/messages";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText } from "@/components/forms/fields";
import { api } from "@/lib/api/client";
import { readText } from "@/lib/files";

/** Sube un archivo de otro sistema y crea el documento que describe. */
export function FileForm({
  path,
  label,
  accept,
  hint,
  children,
  done,
}: {
  path: `/v1/${string}`;
  label: string;
  accept: string;
  hint: string;
  children?: ReactNode;
  done: (id: string) => void;
}) {
  const upload = useMutation({
    mutationFn: async (form: HTMLFormElement) => {
      const { file, ...fields } = Object.fromEntries(
        [...new FormData(form)].filter(([, entry]) => entry !== ""),
      );
      return api(path, {
        method: "POST",
        schema: saved,
        body: { ...fields, message: await readText(file as File) },
      });
    },
    onSuccess: (item, form) => {
      form.reset();
      done(item.id);
    },
  });
  return (
    <form
      aria-label={label}
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        upload.mutate(event.currentTarget);
      }}
    >
      <p className="text-sm text-muted-foreground">{hint}</p>
      <div className="grid items-end gap-3 sm:grid-cols-2">
        <Field
          name="file"
          label="Archivo"
          type="file"
          accept={accept}
          required
        />
        {children}
      </div>
      <FormError error={upload.error ? statusText(upload.error) : ""} />
      {upload.isSuccess && (
        <p role="status" className="text-sm">
          Archivo recibido.
        </p>
      )}
      <Button className="justify-self-start" disabled={upload.isPending}>
        {label}
      </Button>
    </form>
  );
}
