import { ErpWorkspace } from "@/components/erp/workspace";
import { SellerWorkspace } from "@/components/market/seller-workspace";
export default function Page() {
  return (
    <div className="grid min-w-0 gap-6">
      <SellerWorkspace />
      <ErpWorkspace mode="ventas" />
    </div>
  );
}
