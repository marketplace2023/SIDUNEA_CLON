"use client";
import { createElement } from "react";
import { usePathname } from "next/navigation";
import { AnimatedShinyText } from "@repo/ui/components/animated-shiny-text";
import { moduleArea, moduleIcon } from "./module-icons";

/** Encabezado común de cada módulo: ícono, área y título. */
export function ModuleTitle({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const path = (usePathname() ?? "").replace(/^\/app\/?/, "");
  const icon = createElement(moduleIcon(path), { size: 24, stroke: 1.6 });
  return (
    <div className={"flex min-w-0 items-center gap-4 " + className}>
      <span
        aria-hidden="true"
        className="relative grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#0f766e] to-[#2f8fb8] text-white shadow-[0_12px_28px_-12px_#0f766e]"
      >
        <span className="absolute inset-0 rounded-2xl ring-1 ring-white/25 ring-inset" />
        {icon}
      </span>
      <div className="min-w-0">
        <AnimatedShinyText className="mx-0 max-w-none text-[11px] font-semibold tracking-[0.14em] text-teal-800/70 uppercase">
          {moduleArea(path)}
        </AnimatedShinyText>
        <h1 className="bg-gradient-to-r from-[#0b2033] via-[#123a55] to-[#0f766e] bg-clip-text pb-0.5 text-2xl font-semibold tracking-tight text-balance text-transparent sm:text-3xl">
          {children}
        </h1>
      </div>
    </div>
  );
}
