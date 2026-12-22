"use client";
import type { FormEvent, ReactNode } from "react";
import { Button } from "@repo/ui/components/button";
import { inputStyle } from "@/components/forms/fields";

export type Option = { id: string; title: string };
export type Command = { path: string; body: object };
export type Send = (command: Command, done?: () => void) => void;
export const quantity = {
  type: "number",
  min: "0.0001",
  step: "0.0001",
  required: true,
} as const;

export function Select({
  name,
  label,
  items,
  value = "",
  empty = "Seleccionar",
  optional = false,
  change,
}: {
  name: string;
  label: string;
  items: Option[];
  value?: string;
  empty?: string;
  optional?: boolean;
  change?: (value: string) => void;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      {label}
      <select
        name={name}
        className={inputStyle}
        required={!optional}
        defaultValue={value}
        onChange={(event) => change?.(event.target.value)}
      >
        <option value="">{empty}</option>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.title}
          </option>
        ))}
      </select>
    </label>
  );
}
// Lee un formulario: omite los campos vacíos y pasa las fechas con hora a UTC.
export function read(form: HTMLFormElement) {
  const values: Record<string, string> = {};
  for (const [key, raw] of new FormData(form)) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const field = form.elements.namedItem(key);
    values[key] =
      field instanceof HTMLInputElement && field.type === "datetime-local"
        ? new Date(raw).toISOString()
        : raw.trim();
  }
  return values;
}
export function ActionForm({
  label,
  submit,
  children,
}: {
  label: string;
  submit: (values: Record<string, string>, form: HTMLFormElement) => void;
  children?: ReactNode;
}) {
  return (
    <form
      className="grid items-end gap-3 sm:grid-cols-2"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        submit(read(event.currentTarget), event.currentTarget);
      }}
    >
      {children}
      <Button className="justify-self-start">{label}</Button>
    </form>
  );
}
export function Fold({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <details className="border-t pt-3 text-sm">
      <summary className="cursor-pointer font-medium">{title}</summary>
      <div className="mt-3 grid gap-3">{children}</div>
    </details>
  );
}
export function Evidence({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return (
    <a
      className="justify-self-start underline underline-offset-4"
      href={`/v1/document-versions/${id}/content?inline=1`}
      target="_blank"
      rel="noreferrer"
    >
      {children}
    </a>
  );
}
export function Facts({
  items,
}: {
  items: (readonly [string, ReactNode] | false | null | undefined)[];
}) {
  return (
    <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
      {items.map(
        (item) =>
          item && (
            <div key={item[0]} className="min-w-0">
              <dt className="text-muted-foreground">{item[0]}</dt>
              <dd className="font-medium break-words tabular-nums">
                {item[1]}
              </dd>
            </div>
          ),
      )}
    </dl>
  );
}
