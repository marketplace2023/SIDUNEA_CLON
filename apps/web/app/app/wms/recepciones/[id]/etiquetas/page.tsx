import { notFound } from "next/navigation";
import { uuidSchema } from "@repo/contracts/common/ids";
import { ReceiptLabels } from "@/components/deposit/receipt-labels";

export default async function ReceiptLabelsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = uuidSchema.safeParse((await params).id);
  if (!id.success) notFound();
  return <ReceiptLabels receiptId={id.data} />;
}
