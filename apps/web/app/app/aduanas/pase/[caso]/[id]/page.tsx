import { ExitPassPrint } from "@/components/customs/exit-pass";
export default async function Page({
  params,
}: {
  params: Promise<{ caso: string; id: string }>;
}) {
  const { caso, id } = await params;
  return <ExitPassPrint caseId={caso} passId={id} />;
}
