"use client";
import { useWorkspace } from "@/components/shell/workspace";
import { ErpWorkspace } from "@/components/erp/workspace";
import { DepositWorkspace } from "@/components/deposit/workspace";

export default function DepositFinancePage() {
  const profile = useWorkspace();
  const agd = profile.memberships.some(
    (m) =>
      m.organizationId === profile.active?.organizationId && m.kind === "agd",
  );
  return (
    <div className="grid min-w-0 gap-6">
      {agd && <DepositWorkspace />}
      <ErpWorkspace mode="finanzas" />
    </div>
  );
}
