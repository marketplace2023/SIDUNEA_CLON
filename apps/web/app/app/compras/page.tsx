import { ErpWorkspace } from "@/components/erp/workspace";
import { BuyerWorkspace } from "@/components/market/quotation-workspace";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    prestador?: string;
    servicio?: string;
    pedido?: string;
  }>;
}) {
  const params = await searchParams;
  return (
    <div className="grid min-w-0 gap-6">
      <BuyerWorkspace
        seller={
          typeof params.prestador === "string" ? params.prestador : undefined
        }
        service={
          typeof params.servicio === "string" ? params.servicio : undefined
        }
        orderId={typeof params.pedido === "string" ? params.pedido : undefined}
      />
      <ErpWorkspace mode="compras" />
    </div>
  );
}
