import type { AnonymousReportInput, CloseReportsInput, IdentifiedReportInput, OpenReportGroup } from "@tudomacae/advertiser-identity/contentReport";
import type { ModerationResult } from "@tudomacae/advertiser-identity/moderation";
import { route } from "./route";

type Submitted = { hidden: ModerationResult | null };

/** The Worker resolves the actor from the session. An anonymous report travels without one. */
export const contentReports = {
  submitAnonymous: route<(input: AnonymousReportInput) => Promise<Submitted>>("reports.submitAnonymous", input => input, true),
  submitIdentified: route<(input: IdentifiedReportInput) => Promise<Submitted>>("reports.submitIdentified", input => input, true),
  close: route<(input: CloseReportsInput) => Promise<{ closed: number }>>("reports.close", input => input, true),
  countOpen: route<() => Promise<number>>("reports.count", () => null),
  listOpen: route<() => Promise<OpenReportGroup[]>>("reports.open", () => null),
};
