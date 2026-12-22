import { ReleaseWorkspace } from "@/components/release/workspace";
import { DepositWorkspace } from "@/components/deposit/workspace";

export default function DepositsPage() {
  return (
    <div className="grid gap-6">
      <DepositWorkspace />
      <ReleaseWorkspace />
    </div>
  );
}
