"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { roleHomes, isRole } from "@repo/contracts/identity/role-homes";
import { useWorkspace } from "@/components/shell/workspace";
export default function RoleEntry() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const { memberships, active, homePath } = useWorkspace();
  const role = isRole(code) ? roleHomes[code] : null;
  const target =
    role &&
    memberships.some(
      (m) =>
        m.roleCode === code &&
        m.organizationId === active?.organizationId &&
        (!m.recintoId || m.recintoId === active?.recintoId),
    )
      ? role.path
      : null;
  useEffect(() => {
    if (target) router.replace(target);
  }, [router, target]);
  if (target) return <p role="status">Abriendo el panel…</p>;
  return (
    <section className="space-y-3 rounded-xl border p-6">
      <ModuleTitle>{role?.name ?? "Perfil desconocido"}</ModuleTitle>
      <p>
        Este perfil no está disponible en tu contexto actual. Comprueba la
        organización y el recinto seleccionados.
      </p>
      <Link className="text-blue-800 underline" href={homePath}>
        Abrir mi espacio
      </Link>
    </section>
  );
}
