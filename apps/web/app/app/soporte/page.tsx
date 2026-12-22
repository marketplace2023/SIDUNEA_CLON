import { uuidSchema } from "@repo/contracts/common/ids";
import { TicketWorkspace } from "@/components/support/ticket-workspace";

export default async function SupportPage({
  searchParams,
}: {
  searchParams: Promise<{ ticket?: string | string[] }>;
}) {
  const query = uuidSchema.safeParse((await searchParams).ticket);
  return <TicketWorkspace key={query.data} initialTicket={query.data} />;
}
