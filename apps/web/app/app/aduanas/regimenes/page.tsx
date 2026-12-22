import { SpecialRegimes } from "@/components/customs/regimes";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ vista?: string }>;
}) {
  const { vista } = await searchParams;
  return (
    <SpecialRegimes initial={vista === "garantias" ? "garantias" : undefined} />
  );
}
