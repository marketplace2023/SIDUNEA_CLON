import Image from "next/image";
import Link from "next/link";
import {
  IconArrowRight,
  IconFingerprint,
  IconLayoutDashboard,
  IconLock,
  IconShieldCheck,
} from "@repo/ui/components/portal-icons";
import { AnimatedShinyText } from "@repo/ui/components/animated-shiny-text";
import { BorderBeam } from "@repo/ui/components/border-beam";
import { DotPattern } from "@repo/ui/components/dot-pattern";
import { Marquee } from "@repo/ui/components/marquee";
import { BackgroundBeams } from "@repo/ui/components/ui/background-beams";
import { Spotlight } from "@repo/ui/components/ui/spotlight-new";
import { AgdLogo } from "@/components/brand/agd-logo";
import { Reveal } from "./reveal";

const modules = [
  "Depósito y custodia",
  "Aduana documental",
  "Terminal TOS",
  "Almacén WMS",
  "ERP y finanzas",
  "Transporte y puerta",
  "Cumplimiento fiscal",
  "Marketplace",
  "Academia",
  "Soporte",
];

const asideCopy = {
  signin: {
    title: "Retoma tu operación",
    description:
      "Entra al entorno de tu empresa y vuelve a los paneles y tareas de tu rol.",
    items: [
      {
        label: "Contexto de trabajo",
        detail: "Tu empresa y recinto determinan qué datos puedes consultar.",
        icon: IconLayoutDashboard,
      },
      {
        label: "Segundo factor",
        detail:
          "Los perfiles que lo requieren verifican el acceso con un autenticador.",
        icon: IconShieldCheck,
      },
    ],
  },
  signup: {
    title: "Incorpora tu equipo al ecosistema",
    description:
      "Usa una invitación para asociarte con tu organización o solicita el alta de una cuenta.",
    items: [
      {
        label: "Con invitación",
        detail:
          "Introduce el código que te compartió el administrador de tu organización.",
        icon: IconArrowRight,
      },
      {
        label: "Sin invitación",
        detail:
          "Plataforma revisará tu solicitud de cuenta antes de activarla.",
        icon: IconFingerprint,
      },
    ],
  },
};

export function AccessFrame({
  mode,
  title,
  description,
  destination,
  children,
}: {
  mode: keyof typeof asideCopy;
  title: string;
  description: string;
  destination?: string;
  children: React.ReactNode;
}) {
  const aside = asideCopy[mode];
  return (
    <main className="relative isolate min-h-[calc(100dvh-4rem)] overflow-hidden bg-[#06182c] px-4 py-6 text-agd-ink sm:px-8 sm:py-10 lg:py-14">
      <BackgroundBeams className="-z-10 opacity-70 motion-reduce:hidden" />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-64 bg-gradient-to-b from-teal-400/10 to-transparent"
      />
      <div className="relative mx-auto grid max-w-[72rem] overflow-hidden rounded-[1.75rem] border border-white/10 bg-white shadow-[0_40px_120px_-20px_rgb(0_0_0/0.55)] lg:grid-cols-[0.97fr_1.03fr]">
        <BorderBeam
          size={260}
          duration={12}
          colorFrom="#5eead4"
          colorTo="#2f8fb8"
          className="motion-reduce:hidden"
        />
        <aside className="relative isolate order-last flex min-w-0 flex-col justify-between overflow-hidden bg-agd-night p-6 text-white sm:p-8 lg:order-first lg:min-h-[38rem] lg:p-10">
          <Image
            src="/terminal-logistica.webp"
            loading="eager"
            alt=""
            fill
            sizes="(min-width: 1024px) 46vw, 100vw"
            className="-z-20 object-cover object-[62%_55%]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-gradient-to-b from-[#06182c]/95 via-[#09233c]/88 to-[#06182c]/97"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 motion-reduce:hidden"
          >
            <Spotlight
              gradientFirst="radial-gradient(68.54% 68.72% at 55.02% 31.46%, hsla(170, 90%, 70%, .16) 0, hsla(170, 90%, 55%, .05) 50%, hsla(170, 90%, 45%, 0) 80%)"
              gradientSecond="radial-gradient(50% 50% at 50% 50%, hsla(200, 90%, 70%, .09) 0, hsla(200, 90%, 55%, .03) 80%, transparent 100%)"
              gradientThird="radial-gradient(50% 50% at 50% 50%, hsla(170, 90%, 70%, .06) 0, hsla(170, 90%, 45%, .02) 80%, transparent 100%)"
            />
          </div>
          <DotPattern
            width={22}
            height={22}
            className="-z-10 fill-white/15 [mask-image:radial-gradient(420px_circle_at_20%_15%,white,transparent)]"
          />
          <Reveal className="relative space-y-5">
            <AgdLogo size={38} />
            <span className="flex w-fit items-center gap-2 rounded-full border border-agd-signal/30 bg-white/5 px-3 py-1.5 text-xs font-semibold backdrop-blur">
              <IconLock
                className="size-3.5 text-agd-signal"
                aria-hidden="true"
              />
              <AnimatedShinyText className="mx-0 max-w-none text-agd-signal/80">
                Espacio de trabajo seguro
              </AnimatedShinyText>
            </span>
            <h2 className="max-w-[15ch] bg-gradient-to-br from-white via-white to-agd-signal bg-clip-text text-3xl leading-[1.04] font-semibold tracking-[-0.045em] text-transparent sm:text-4xl lg:text-5xl">
              {aside.title}
            </h2>
            <p className="max-w-[34ch] text-sm leading-relaxed text-[#dceaf7] sm:text-base">
              {aside.description}
            </p>
          </Reveal>
          <div className="relative mt-7 grid gap-3 lg:mt-10">
            {aside.items.map(({ label, detail, icon: Icon }) => (
              <div
                key={label}
                className="group flex gap-3 rounded-xl border border-white/10 bg-white/[0.06] p-3.5 backdrop-blur-md transition-colors hover:border-agd-signal/40 hover:bg-white/[0.09]"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-teal-400/25 to-sky-500/20 text-agd-signal ring-1 ring-agd-signal/25">
                  <Icon className="size-[1.1rem]" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-semibold">{label}</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#cbdbea]">
                    {detail}
                  </p>
                </div>
              </div>
            ))}
          </div>
          <div className="relative mt-6 space-y-4">
            <Marquee
              pauseOnHover
              className="[--duration:32s] [--gap:0.6rem] p-0 [mask-image:linear-gradient(to_right,transparent,white_12%,white_88%,transparent)]"
            >
              {modules.map((name) => (
                <span
                  key={name}
                  className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium whitespace-nowrap text-[#dceaf7]"
                >
                  {name}
                </span>
              ))}
            </Marquee>
            <Link
              href="/#perfiles"
              className="inline-flex w-fit items-center gap-2 text-sm font-semibold text-agd-signal underline-offset-4 hover:underline"
            >
              Explorar perfiles{" "}
              <IconArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </aside>
        <section
          aria-labelledby="acceso-titulo"
          className="relative isolate flex min-w-0 items-center overflow-hidden px-5 py-8 sm:px-10 sm:py-10 lg:px-12"
        >
          <DotPattern
            width={18}
            height={18}
            className="-z-10 fill-slate-300/60 [mask-image:radial-gradient(360px_circle_at_100%_0%,white,transparent)]"
          />
          <div
            aria-hidden="true"
            className="absolute -top-24 -right-24 -z-10 size-72 rounded-full bg-teal-200/30 blur-3xl"
          />
          <div className="mx-auto w-full max-w-md">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-agd-line bg-agd-mist px-3 py-1 text-xs font-semibold text-agd-blue">
              <IconFingerprint className="size-4" aria-hidden="true" />
              {mode === "signin" ? "Acceso a cuenta" : "Registro de usuario"}
            </div>
            <h1
              id="acceso-titulo"
              className="bg-gradient-to-r from-agd-ink via-agd-blue to-teal-700 bg-clip-text pb-1 text-3xl leading-tight font-semibold tracking-[-0.035em] break-words text-transparent sm:text-4xl"
            >
              {title}
            </h1>
            <p className="mt-2 mb-6 text-sm leading-relaxed text-[#435a73]">
              {description}
            </p>
            {destination && (
              <p className="mb-5 flex items-center gap-2 rounded-lg border border-[#c0d9ee] bg-[#edf5fe] px-3 py-2.5 text-sm font-medium text-agd-blue">
                <IconLayoutDashboard
                  className="size-4 shrink-0"
                  aria-hidden="true"
                />{" "}
                Destino: {destination}
              </p>
            )}
            {children}
          </div>
        </section>
      </div>
    </main>
  );
}
