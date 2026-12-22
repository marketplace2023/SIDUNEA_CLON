import { Verify } from "@/components/lms/verify";
export const metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default async function Page({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  return <Verify code={(await params).code} />;
}
