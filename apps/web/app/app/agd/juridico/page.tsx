import { ReleaseWorkspace } from "@/components/release/workspace";
import { FiscalWorkspace } from "@/components/fiscal/workspace";
import { DepositWorkspace } from "@/components/deposit/workspace";

export default function DepositLegalPage() {
  return (
    <div className="grid gap-6">
      <DepositWorkspace />
      <FiscalWorkspace legal />
      <ReleaseWorkspace />
    </div>
  );
}
