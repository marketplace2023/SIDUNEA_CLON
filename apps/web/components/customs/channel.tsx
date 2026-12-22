import { channels } from "@repo/contracts/customs/selectivity";

type Channel = (typeof channels)[number];
export const channelInfo: Record<
  Channel,
  { name: string; dot: string; text: string }
> = {
  verde: {
    name: "Verde",
    dot: "bg-emerald-600",
    text: "Sigue a la liquidación sin revisión.",
  },
  azul: {
    name: "Azul",
    dot: "bg-blue-600",
    text: "Sale directo y se revisa después.",
  },
  amarillo: {
    name: "Amarillo",
    dot: "bg-amber-400",
    text: "Revisión de documentos. Retiene la liquidación.",
  },
  rojo: {
    name: "Rojo",
    dot: "bg-red-600",
    text: "Revisión de documentos y de la carga. Retiene la liquidación.",
  },
};
export const channelOptions = channels.map((id) => ({
  id,
  title: channelInfo[id].name,
}));
export function ChannelBadge({ channel }: { channel: Channel }) {
  const info = channelInfo[channel];
  return (
    <span className="inline-flex items-center gap-2 rounded-full border bg-background px-2.5 py-1 text-xs font-semibold whitespace-nowrap">
      <span
        aria-hidden="true"
        className={"size-2.5 rounded-full ring-1 ring-black/15 " + info.dot}
      />
      Canal {info.name.toLowerCase()}
    </span>
  );
}
