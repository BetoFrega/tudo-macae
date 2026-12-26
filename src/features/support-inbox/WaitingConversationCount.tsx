import { CountBadge } from "@/components/ui/count-badge";
import { readWaitingCount } from "./supportInbox";

/** The menu keeps working without its count, so a failed read shows nothing; the list reports it. */
export async function WaitingConversationCount() {
  const count = await readWaitingCount().catch(() => 0);
  return <CountBadge count={count ?? 0} one="conversa esperando resposta" many="conversas esperando resposta" />;
}
