"use client";

import { useId, useState, type ComponentProps } from "react";
import { IconEye, IconEyeOff } from "@repo/ui/components/portal-icons";

export function AccessPassword({
  label,
  required,
  ...props
}: Omit<ComponentProps<"input">, "type" | "id"> & { label: string }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <input
          {...props}
          id={id}
          required={required}
          type={visible ? "text" : "password"}
          className="h-11 w-full rounded-lg border border-[#c7d6e7] bg-white px-3 pr-12 text-sm outline-none focus-visible:ring-2 focus-visible:ring-agd-blue"
        />
        <button
          type="button"
          aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
          onClick={() => setVisible(!visible)}
          className="absolute inset-y-1 right-1 grid w-9 place-items-center rounded-md text-[#435a73] outline-none hover:bg-agd-mist focus-visible:ring-2 focus-visible:ring-agd-blue"
        >
          {visible ? (
            <IconEyeOff className="size-4" aria-hidden="true" />
          ) : (
            <IconEye className="size-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );
}
