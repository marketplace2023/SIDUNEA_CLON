import Image from "next/image";
import { MagicCard } from "@repo/ui/components/magic-card";
import Link from "next/link";
import { BentoGrid, BentoGridItem } from "@repo/ui/components/bento-grid";
import {
  IconArrowUpRight,
  IconBox,
  IconBuildingWarehouse,
  IconClipboardCheck,
  IconCoins,
  IconFileCertificate,
  IconFileCheck,
  IconShip,
  IconStack2,
} from "@repo/ui/components/portal-icons";

const engines = [
  {
    title: "Marketplace",
    detail: "Encuentra servicios, compara cotizaciones y confirma pedidos.",
    caption: "Catálogo y contratación",
    href: "/buscar",
    icon: IconStack2,
    width: "lg:col-span-2",
    photo: "scanner",
  },
  {
    title: "Almacén",
    detail: "Ubicación, conteo, cuarentenas e inventario.",
    caption: "WMS",
    href: "/app/paneles?panel=wms",
    icon: IconBuildingWarehouse,
    width: "",
    photo: "warehouse",
  },
  {
    title: "Terminal",
    detail: "Escalas, patio, citas y transferencias.",
    caption: "TOS",
    href: "/app/paneles?panel=tos",
    icon: IconShip,
    width: "",
    photo: "terminal",
  },
  {
    title: "Depósito y liberación",
    detail: "Recibe mercancía, controla su custodia y valida la entrega.",
    caption: "AGD",
    href: "/app/paneles?panel=operaciones",
    icon: IconBox,
    width: "lg:col-span-2",
    photo: "port",
  },
  {
    title: "Aduana",
    detail: "Expedientes, mandatos, pagos y pases de salida.",
    caption: "Gestión documental",
    href: "/app/paneles?panel=aduana",
    icon: IconFileCheck,
    width: "",
    photo: "customs",
  },
  {
    title: "Fiscal",
    detail: "Soportes fiscales, obligaciones y retenciones.",
    caption: "Cumplimiento",
    href: "/app/erp/contabilidad",
    icon: IconClipboardCheck,
    width: "",
    photo: "finance",
  },
  {
    title: "Finanzas y ERP",
    detail: "Cargos, facturación, cobros, conciliación y contabilidad.",
    caption: "Gestión financiera",
    href: "/app/paneles?panel=finanzas",
    icon: IconCoins,
    width: "lg:col-span-2",
    photo: "office",
  },
  {
    title: "Formación y competencias",
    detail: "Cursos, evaluaciones, constancias y requisitos por puesto.",
    caption: "LMS",
    href: "/cursos",
    icon: IconFileCertificate,
    width: "lg:col-span-2",
    photo: "training",
  },
] as const;

export function ModuleDirectory() {
  return (
    <section
      id="ecosistema"
      aria-labelledby="ecosistema-titulo"
      className="scroll-mt-6"
    >
      <div className="mb-7 grid gap-3 lg:grid-cols-[1fr_0.62fr] lg:items-end">
        <div>
          <p className="mb-2 text-sm font-semibold text-agd-blue">
            Mapa del ecosistema
          </p>
          <h2
            id="ecosistema-titulo"
            className="max-w-2xl text-3xl font-semibold tracking-tight text-agd-ink sm:text-[2.8rem] sm:leading-[1.05]"
          >
            Ocho motores para una misma operación
          </h2>
        </div>
        <p className="max-w-lg text-sm leading-relaxed text-[#435a73] sm:text-base">
          Elige el espacio que necesitas. Identidad, documentos, auditoría y
          reportes acompañan todo el recorrido.
        </p>
      </div>
      <BentoGrid className="grid-cols-1 gap-4 sm:grid-cols-2 md:auto-rows-auto md:grid-cols-2 lg:grid-cols-4">
        {engines.map(({ icon: Icon, ...engine }) => (
          <Link
            key={engine.title}
            href={engine.href}
            className={`group min-w-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-600 ${engine.width}`}
          >
            <MagicCard
              gradientFrom="#4ee6ca"
              gradientTo="#2384a1"
              gradientColor="#2384a1"
              gradientOpacity={0.2}
              className="h-full rounded-2xl bg-[#173d4d] p-px"
            >
              <BentoGridItem
                className="relative isolate h-full min-h-[14rem] space-y-0 overflow-hidden rounded-[15px] border-0 bg-agd-night p-5 text-white sm:min-h-[16rem]"
                header={
                  <>
                    <Image
                      src={`/portada/${engine.photo}.webp`}
                      alt=""
                      fill
                      sizes={
                        engine.width
                          ? "(min-width: 1024px) 48vw, 95vw"
                          : "(min-width: 640px) 47vw, 95vw"
                      }
                      className="-z-20 object-cover transition-transform duration-700 group-hover:scale-105 motion-reduce:transition-none"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 -z-10 bg-linear-to-t from-[#061725] from-5% via-[#061725]/75 via-38% to-[#061725]/20"
                    />
                    <div className="flex justify-between">
                      <span className="flex items-center gap-2 rounded-md bg-[#082133]/90 px-2.5 py-1.5 text-xs font-semibold text-[#b7f7e8]">
                        <Icon size={17} aria-hidden="true" />
                        {engine.caption}
                      </span>
                      <IconArrowUpRight
                        size={34}
                        aria-hidden="true"
                        className="rounded-full bg-white p-2 text-agd-ink transition-colors group-hover:bg-agd-signal"
                      />
                    </div>
                  </>
                }
                title={
                  <h3 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
                    {engine.title}
                  </h3>
                }
                description={
                  <p className="max-w-md text-sm leading-relaxed text-slate-100">
                    {engine.detail}
                  </p>
                }
              />
            </MagicCard>
          </Link>
        ))}
      </BentoGrid>
    </section>
  );
}
