"use server";

import { revalidatePath } from "next/cache";
import { forbidden, redirect, unauthorized } from "next/navigation";
import { anonymousReportSchema, closeReportsSchema, identifiedReportSchema } from "@tudomacae/advertiser-identity/contentReport";
import { restorePhotosSchema } from "@tudomacae/advertiser-identity/contentReportPhotos";
import { ModerationError } from "@tudomacae/advertiser-identity/moderation";
import { z } from "zod";
import { ClassifiedsRequestError } from "@tudomacae/classifieds-client/protocol";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import type { ModerationOutcome } from "@/features/moderation/moderationOutcome";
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

const challengeOf = (input: unknown) => challenged.safeParse(input).data?.challengeToken;
const challenged = z.object({ challengeToken: z.string().max(2048).optional() });

/** The reported page may be gone already, so the confirmation has an address of its own. */
function confirm(outcome: ModerationOutcome, mode: "anonima" | "identificada" | "identificada-fotos" | "identificada-julgadas", staying: number[] = []) {
  if (outcome.success) redirect(`/denunciar/enviada?forma=${mode}${staying.length ? `&ficam=${staying.join(",")}` : ""}`);
  return outcome;
}

export async function submitAnonymousReport(input: unknown): Promise<ModerationOutcome> {
  const value = anonymousReportSchema.safeParse(input);
  if (!value.success) return { success: false, error: value.error.issues[0]!.message };
  const report = { ...value.data, challengeToken: challengeOf(input) };
  return confirm(await run("submit_anonymous", () => contentReports.submitAnonymous(report), () => undefined), "anonima");
}

export async function submitIdentifiedReport(input: unknown): Promise<ModerationOutcome> {
  if (!await getCurrentUser()) return unauthorized();
  const value = identifiedReportSchema.safeParse(input);
  if (!value.success) return { success: false, error: value.error.issues[0]!.message };
  let scheduled = false;
  let staying: number[] = [];
  const report = { ...value.data, challengeToken: challengeOf(input) };
  const outcome = await run("submit_identified", () => contentReports.submitIdentified(report), (result) => {
    scheduled = result.scheduled;
    staying = result.staying ?? [];
  });
  // The form promised that marked photos leave in time, so the person must hear when an earlier decision keeps them.
  const judged = value.data.category === "intimate" && value.data.photos.length > 0;
  return confirm(outcome, scheduled ? "identificada-fotos" : judged ? "identificada-julgadas" : "identificada", scheduled ? staying : []);
}

async function administering<Value>(schema: z.ZodType<Value>, input: unknown, operation: string, execute: (value: Value) => Promise<unknown>): Promise<ModerationOutcome> {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!user.isAdmin) return forbidden();
  const value = schema.safeParse(input);
  if (!value.success) return { success: false, error: value.error.issues[0]!.message };
  // A photo leaves or returns on the page of its Anúncio, its Negócio and every listing that shows it; these decisions are rare enough to refresh all of them.
  return run(operation, () => execute(value.data), () => revalidatePath("/", "layout"));
}

export async function closeReports(input: unknown) {
  return administering(closeReportsSchema, input, "close", contentReports.close);
}

export async function restorePhotos(input: unknown) {
  return administering(restorePhotosSchema, input, "restore_photos", contentReports.restorePhotos);
}
