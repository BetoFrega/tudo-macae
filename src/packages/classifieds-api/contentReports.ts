import type { RestorePhotosInput } from "@tudomacae/advertiser-identity/contentReportPhotos";
import type { AnonymousReportInput, CloseReportsInput, IdentifiedReportInput, OpenReportGroup } from "@tudomacae/advertiser-identity/contentReport";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { route } from "./route";

/** The form's Turnstile token, which the Worker checks and drops. */
type Challenge = { challengeToken?: string | undefined };
type Submitted = { scheduled: boolean; /** Numbers, on the form, of the marked photos that stay. */ staying?: number[] };
type Reference = { kind: ModerationTargetKind; id: string };

/** The Worker resolves the actor from the session. An anonymous report travels without one. */
export const contentReports = {
  submitAnonymous: route<(input: AnonymousReportInput & Challenge) => Promise<Submitted>>("reports.submitAnonymous", input => input, true),
  submitIdentified: route<(input: IdentifiedReportInput & Challenge) => Promise<Submitted>>("reports.submitIdentified", input => input, true),
  close: route<(input: CloseReportsInput) => Promise<{ closed: number }>>("reports.close", input => input, true),
  countOpen: route<() => Promise<number>>("reports.count", () => null),
  listOpen: route<() => Promise<OpenReportGroup[]>>("reports.open", () => null),
  /** The photos that the public can open, by path. */
  listPhotos: route<(input: Reference) => Promise<string[]>>("reports.photos", input => input),
  /** The photos of one content that are off the site, for an administrator. */
  listWithheld: route<(input: Reference) => Promise<string[]>>("reports.withheld", input => input),
  restorePhotos: route<(input: RestorePhotosInput) => Promise<{ restored: boolean }>>("reports.restorePhotos", input => input, true),
};
