import { SellerPage } from "@/components/market/catalog";

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <SellerPage slug={slug} />;
}
