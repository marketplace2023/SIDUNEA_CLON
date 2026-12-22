import { HelpArticle } from "@/components/support/help-center";

export default async function HelpArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <HelpArticle slug={slug} />;
}
