import { CountBadge } from "@/components/ui/count-badge";
import { countOpenReports } from "./openReports";

/** The menu keeps working without its count; the queue reports a failed read. */
export async function OpenReportCount() {
  const count = await countOpenReports().catch(() => 0);
  return <CountBadge count={count} one="denúncia esperando decisão" many="denúncias esperando decisão" />;
}
