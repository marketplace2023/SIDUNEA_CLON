import { ErpWorkspace } from "@/components/erp/workspace";
import { FiscalWorkspace } from "@/components/fiscal/workspace";
export default function Page() {
  return (
    <div className="grid min-w-0 gap-6">
      <FiscalWorkspace />
      <ErpWorkspace mode="contabilidad" />
    </div>
  );
}
