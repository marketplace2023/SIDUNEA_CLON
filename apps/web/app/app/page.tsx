"use client";

import { visiblePanels } from "@repo/contracts/ops/dashboards";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useWorkspace } from "@/components/shell/workspace";

export default function AppPage() {
  const session = useWorkspace();
  const router = useRouter();
  const kind = session.memberships.find(
    (membership) =>
      membership.organizationId === session.active?.organizationId,
  )?.kind;
  const target =
    session.active && visiblePanels(session.permissions, kind).length > 0
      ? "/app/paneles"
      : session.homePath;
  useEffect(() => {
    router.replace(target);
  }, [router, target]);
  return <p role="status">Abriendo tu espacio de trabajo…</p>;
}
