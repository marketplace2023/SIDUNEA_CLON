import { BulletinPrint } from "@/components/customs/bulletin";
export default async function Page({
  params,
}: {
  params: Promise<{ caso: string; id: string }>;
}) {
  const { caso, id } = await params;
  return <BulletinPrint caseId={caso} bulletinId={id} />;
}
