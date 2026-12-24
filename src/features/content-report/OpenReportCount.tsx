import { WaitingCount } from "@/components/admin-list/WaitingCount";
import { countOpenReports } from "./openReports";

/** The menu keeps working without its count; the queue reports a failed read. */
export async function OpenReportCount() {
  const count = await countOpenReports().catch(() => 0);
  if (count === 0) return null;
  return <WaitingCount count={count} one="denúncia esperando decisão" many="denúncias esperando decisão" />;
}
