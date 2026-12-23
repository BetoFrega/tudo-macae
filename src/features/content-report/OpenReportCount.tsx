import { WaitingCount } from "@/components/admin-list/WaitingCount";
import { readOpenReports } from "./openReports";

/** The menu keeps working without its count; the queue reports a failed read. */
export async function OpenReportCount() {
  const queue = await readOpenReports().catch(() => null);
  const count = (queue?.groups ?? []).reduce((total, group) => total + group.reports.length, 0);
  if (count === 0) return null;
  return <WaitingCount count={count} one="denúncia esperando decisão" many="denúncias esperando decisão" />;
}
