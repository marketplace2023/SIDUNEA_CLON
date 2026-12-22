import { SearchPage } from "@/components/market/catalog";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = Object.fromEntries(
    Object.entries(await searchParams).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === "string" && !!entry[1],
    ),
  );
  return <SearchPage params={params} />;
}
