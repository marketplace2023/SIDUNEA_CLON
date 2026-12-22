import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  IconArrowRight,
  IconArrowUpRight,
  IconLifebuoy,
  IconSearch,
} from "@repo/ui/components/portal-icons";
import { Button } from "@repo/ui/components/button";
import {
  CatalogSearch,
  Categories,
  Listings,
} from "@/components/market/catalog";
import { ModuleDirectory } from "@/components/portal/module-directory";

import { Reveal } from "@/components/portal/reveal";
import { RoleDirectory } from "@/components/portal/role-directory";
import { SystemStatus } from "@/components/system-status";

export const metadata: Metadata = {
  title: "Ecosistema AGD | Operación logística",
  description:
    "Contrata servicios y conecta terminal, depósito, aduana, despacho, finanzas y formación en el espacio de tu organización.",
};

export default function Home() {
  return (
    <main className="bg-agd-mist text-agd-ink">
      <section
        aria-labelledby="portal-titulo"
        className="relative isolate overflow-hidden bg-agd-night text-white"
      >
        <Image
          src="/portada/hero.webp"
          alt="Terminal ilustrativa con grúas y contenedores de carga"
          fill
          sizes="100vw"
          preload
          className="object-cover object-[67%_54%]"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#061725] from-4% via-[#061725]/72 via-41% to-[#061725]/5"
          aria-hidden="true"
        />

        <div className="relative mx-auto grid max-w-7xl gap-8 px-5 pt-11 pb-16 sm:px-8 sm:pt-16 sm:pb-20 lg:min-h-[610px] lg:items-center lg:pt-20 lg:pb-24">
          <Reveal className="min-w-0">
            <p className="mb-5 text-sm font-semibold tracking-wide text-agd-signal">
              Ecosistema de operación logística
            </p>
            <h1
              id="portal-titulo"
              className="max-w-[16ch] text-[clamp(2.45rem,5.15vw,4.5rem)] leading-[1.02] font-semibold tracking-[-0.054em] text-balance"
            >
              Del pedido a la entrega, todos tus equipos conectados
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#e1ebf5] sm:text-lg">
              Contrata servicios y coordina terminal, almacén, aduana, despacho,
              finanzas y formación desde el espacio de tu organización.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button
                asChild
                size="lg"
                className="h-11 bg-agd-signal px-4 font-semibold text-[#0a2f2b] hover:bg-[#ceeddf] focus-visible:ring-agd-signal/80"
              >
                <Link href="/app">
                  Abrir mi espacio <IconArrowRight aria-hidden="true" />
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                size="lg"
                className="h-11 border-white/45 bg-agd-night/55 px-4 text-white hover:bg-white hover:text-agd-ink"
              >
                <Link href="#perfiles">Explorar paneles</Link>
              </Button>
            </div>
          </Reveal>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div
          id="catalogo"
          className="relative -mt-7 grid scroll-mt-10 items-center gap-4 rounded-2xl border border-agd-line bg-white p-4 shadow-[0_12px_28px_rgb(13_42_73/0.09)] sm:p-5 lg:grid-cols-[minmax(0,0.65fr)_minmax(0,1.35fr)]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <IconSearch
              className="size-6 shrink-0 text-agd-blue"
              aria-hidden="true"
            />
            <div>
              <h2 className="font-semibold text-agd-ink">
                Encuentra un prestador
              </h2>
              <p className="text-sm leading-snug text-[#435a73]">
                Busca almacenaje, transporte, terminal o aduana.
              </p>
            </div>
          </div>
          <CatalogSearch prominent />
        </div>
        <div className="space-y-12 pt-12 pb-12 sm:space-y-16 sm:pt-16 sm:pb-16">
          <ModuleDirectory />
        </div>
      </div>

      <div className="border-y border-agd-line bg-white">
        <div className="mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-18">
          <Categories />
          <section
            aria-labelledby="servicios-recientes"
            className="mt-12 space-y-5 border-t border-agd-line pt-9"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
              <h2
                id="servicios-recientes"
                className="text-2xl font-semibold tracking-tight sm:text-3xl"
              >
                Servicios recientes
              </h2>
              <Link
                href="/buscar"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-agd-blue underline-offset-4 hover:underline"
              >
                Buscar en el catálogo{" "}
                <IconArrowUpRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
            <Listings params={{ limit: "6" }} compact />
          </section>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-16">
        <RoleDirectory />
      </div>

      <footer className="bg-agd-night text-white">
        <div className="mx-auto grid max-w-7xl gap-6 px-5 py-8 sm:px-8 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <Link href="/" className="text-lg font-semibold">
              Ecosistema AGD
            </Link>
            <nav
              aria-label="Recursos"
              className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm text-[#d4e3f0]"
            >
              <Link
                href="/ayuda"
                className="inline-flex items-center gap-1.5 hover:underline"
              >
                <IconLifebuoy className="size-4" aria-hidden="true" /> Consultar
                el centro de ayuda
              </Link>
              <Link href="/cursos" className="hover:underline">
                Cursos
              </Link>
              <Link href="/constancias" className="hover:underline">
                Verificar constancia
              </Link>
            </nav>
          </div>
          <SystemStatus compact />
        </div>
      </footer>
    </main>
  );
}
