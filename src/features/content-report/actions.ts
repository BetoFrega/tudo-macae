"use server";

import { revalidatePath } from "next/cache";
import { forbidden, redirect, unauthorized } from "next/navigation";
import { anonymousReportSchema, closeReportsSchema, identifiedReportSchema } from "@tudomacae/advertiser-identity/contentReport";
import { ModerationError, type ModerationResult } from "@tudomacae/advertiser-identity/moderation";
import { ClassifiedsRequestError } from "@tudomacae/classifieds-client/protocol";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import type { ModerationOutcome } from "@/features/moderation/moderationOutcome";
import { refreshPublicPages } from "@/features/moderation/refreshPublicPages";
import { operationalContext } from "@/lib/operationalContext";
import { contentReports } from "@/packages/classifieds-api/contentReports";

function reportFailure(details: Record<string, unknown>) {
  console.error(JSON.stringify({ event: "content_report.failed", ...operationalContext(), route: "server-action:content-report", ...details }));
}

async function run<Result>(operation: string, execute: () => Promise<Result>, after: (result: Result) => void): Promise<ModerationOutcome> {
  try {
    after(await execute());
    return { success: true };
  }
  catch (error) {
    if (error instanceof ModerationError) return { success: false, error: error.message };
    if (!(error instanceof ClassifiedsRequestError)) reportFailure({ operation, outcome: "unexpected_failure", operationId: crypto.randomUUID(), cause: error instanceof Error ? error.name : "UnknownError" });
    else if (!error.serverReportedFailure) reportFailure({ operation, outcome: "authority_failure", requestId: error.requestId, cause: error.code });
    return { success: false, error: "Não foi possível enviar. Tente novamente." };
  }
}

/** The reported page may be gone already, so the confirmation has an address of its own. */
function confirm(outcome: ModerationOutcome, mode: "anonima" | "identificada" | "identificada-no-ar") {
  if (outcome.success) redirect(`/denunciar/enviada?forma=${mode}`);
  return outcome;
}

export async function submitAnonymousReport(input: unknown): Promise<ModerationOutcome> {
  const value = anonymousReportSchema.safeParse(input);
  if (!value.success) return { success: false, error: value.error.issues[0]!.message };
  return confirm(await run("submit_anonymous", () => contentReports.submitAnonymous(value.data), () => undefined), "anonima");
}

export async function submitIdentifiedReport(input: unknown): Promise<ModerationOutcome> {
  if (!await getCurrentUser()) return unauthorized();
  const value = identifiedReportSchema.safeParse(input);
  if (!value.success) return { success: false, error: value.error.issues[0]!.message };
  let hidden: ModerationResult | null = null;
  const outcome = await run("submit_identified", () => contentReports.submitIdentified(value.data), (result) => {
    hidden = result.hidden;
    if (hidden) refreshPublicPages(hidden);
  });
  // The form promised that an intimate image leaves at once, so the person must hear when it did not.
  return confirm(outcome, value.data.category === "intimate" && !hidden ? "identificada-no-ar" : "identificada");
}

export async function closeReports(input: unknown): Promise<ModerationOutcome> {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!user.isAdmin) return forbidden();
  const value = closeReportsSchema.safeParse(input);
  if (!value.success) return { success: false, error: value.error.issues[0]!.message };
  return run("close", () => contentReports.close(value.data), () => revalidatePath("/admin", "layout"));
}
