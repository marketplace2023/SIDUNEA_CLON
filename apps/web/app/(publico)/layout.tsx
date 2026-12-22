import Link from "next/link";
import { AgdLogo } from "@/components/brand/agd-logo";
import { IconArrowUpRight } from "@repo/ui/components/portal-icons";

const navigation = [
  ["/#ecosistema", "Ecosistema"],
  ["/#perfiles", "Paneles"],
  ["/buscar", "Servicios"],
  ["/arancel", "Arancel"],
  ["/cursos", "Formación"],
  ["/ayuda", "Ayuda"],
] as const;

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh">
      <a
        href="#contenido-publico"
        className="sr-only z-10 bg-white p-3 font-semibold text-agd-blue focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Saltar al contenido
      </a>
      <header className="border-b border-white/15 bg-agd-night text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3.5 sm:px-8">
          <Link
            href="/"
            aria-label="Ecosistema AGD, inicio"
            className="shrink-0 rounded-lg"
          >
            <AgdLogo size={32} />
          </Link>
          <nav
            aria-label="Público"
            className="order-last flex w-full flex-wrap items-center gap-x-4 gap-y-0 border-t border-white/15 pt-1 text-sm text-[#e0eaf4] lg:order-none lg:w-auto lg:border-0 lg:pt-0"
          >
            {navigation.map(([href, label]) => (
              <Link
                key={href}
                href={href}
                className="py-2 font-medium underline-offset-4 hover:text-white hover:underline"
              >
                {label}
              </Link>
            ))}
          </nav>
          <nav
            aria-label="Acceso"
            className="flex flex-wrap items-center gap-2 text-sm sm:gap-3"
          >
            <Link
              href="/conectarse"
              className="py-2 font-medium underline-offset-4 hover:underline"
            >
              Entrar
            </Link>
            <Link
              href="/registro"
              className="inline-flex items-center gap-1 rounded-lg border border-white/30 bg-white/10 px-2.5 py-2 font-semibold text-white hover:bg-white hover:text-agd-ink"
            >
              Crear cuenta{" "}
              <IconArrowUpRight
                className="hidden size-3.5 sm:block"
                aria-hidden="true"
              />
            </Link>
          </nav>
        </div>
      </header>
      <div id="contenido-publico" tabIndex={-1}>
        {children}
      </div>
    </div>
  );
}
