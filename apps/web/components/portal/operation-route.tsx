import { IconArrowRight, IconRoute } from "@repo/ui/components/portal-icons";

const stages = [
  { title: "Pedido", detail: "Cotización y contratación" },
  { title: "Recepción", detail: "Ingreso, conteo y custodia" },
  { title: "Conformidad", detail: "Evidencias y retenciones" },
  { title: "Despacho", detail: "Entrega y control de puerta" },
];

export function OperationRoute() {
  return (
    <section
      aria-label="Recorrido de la carga"
      className="rounded-2xl border border-white/25 bg-agd-night/85 p-4 text-white shadow-2xl shadow-[#031120]/35 backdrop-blur-md sm:p-6"
    >
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-white/15 pb-4">
        <div className="flex items-center gap-3">
          <IconRoute className="size-5 text-agd-signal" aria-hidden="true" />
          <h2 className="text-sm font-semibold sm:text-base">
            Recorrido de la carga
          </h2>
        </div>
        <span className="rounded border border-agd-signal/30 px-2 py-1 font-mono text-[0.65rem] text-agd-signal">
          AGD
        </span>
      </div>
      <ol className="grid grid-cols-2 gap-x-4 gap-y-3">
        {stages.map(({ title, detail }, index) => (
          <li
            key={title}
            className="min-w-0 border-t border-white/15 pt-2.5 first:border-0 first:pt-0 [&:nth-child(2)]:border-0 [&:nth-child(2)]:pt-0"
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-agd-signal">
              {String(index + 1).padStart(2, "0")}
              {index < stages.length - 1 && (
                <IconArrowRight className="size-3" aria-hidden="true" />
              )}
            </span>
            <span className="mt-1 block text-sm font-semibold">{title}</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-[#b9cbde]">
              {detail}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
