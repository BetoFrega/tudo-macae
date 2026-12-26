"use server";
import { accountAccess } from "@/integrations/authentication/accountAccess";
import type { AccountCredentials } from "@tudomacae/authentication/account-access";
import { continuedReportPath } from "@/features/content-report/reportPath";
import { claimDestination, verificationContinueUrl } from "../emailVerificationReads";

/** A continuation makes the sign-up verification link return to that claim or report. */
export async function register(input: AccountCredentials, continuation: { claim?: string; report?: string } = {}) {
  const destination = await claimDestination(continuation.claim) ?? continuedReportPath(continuation.report);
  return accountAccess.register(input, destination && verificationContinueUrl(destination, continuation));
}
