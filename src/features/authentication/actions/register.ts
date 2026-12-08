"use server";
import { accountAccess } from "@/integrations/authentication/accountAccess";
import type { AccountCredentials } from "@tudomacae/authentication/account-access";
import { claimDestination, verificationContinueUrl } from "../emailVerificationReads";

/** A claim continuation makes the sign-up verification link return to that claim. */
export async function register(input: AccountCredentials, continuation: { claim?: string } = {}) {
  const destination = await claimDestination(continuation.claim);
  return accountAccess.register(input, destination && verificationContinueUrl(destination, continuation));
}
