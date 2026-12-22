type MarkProps = { size?: number; className?: string };

/** Isotipo AGD: un bulto de carga visto en perspectiva. */
export function AgdMark({ size = 34, className }: MarkProps) {
  return (
    <svg
      viewBox="0 0 36 38"
      width={size}
      height={Math.round((size * 38) / 36)}
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path fill="#53e0c4" d="M18 1 35 10 18 19 1 10Z" />
      <path fill="#24ac9d" d="M1 14 16 22V37L1 29Z" />
      <path fill="#a7f3df" d="M35 14 20 22V37L35 29Z" />
      <path stroke="#0d2439" strokeWidth="2.5" d="m9 5 18 10" />
    </svg>
  );
}

/** Logotipo completo para fondos oscuros. */
export function AgdLogo({
  size = 34,
  className,
}: MarkProps & { size?: number }) {
  return (
    <span className={"inline-flex items-center gap-3 " + (className ?? "")}>
      <AgdMark size={size} />
      <span className="text-xl leading-none font-semibold tracking-tight text-white">
        AGD{" "}
        <span className="text-sm font-normal text-slate-400">Ecosistema</span>
      </span>
    </span>
  );
}
