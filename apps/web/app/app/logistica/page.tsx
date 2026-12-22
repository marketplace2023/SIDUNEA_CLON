import { BuyerWorkspace } from "@/components/market/quotation-workspace";
import { ErpWorkspace } from "@/components/erp/workspace";
export default function LogisticsPage() {
  return (
    <>
      <BuyerWorkspace />
      <ErpWorkspace mode="compras" />
    </>
  );
}
