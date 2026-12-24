import { cookies } from "next/headers";
import { referralParameter } from "@tudomacae/advertiser-identity/businessReferral";

/** The invitation the visitor arrived with, read on the server: a referral sent by the browser's form is never accepted. */
export async function referralCookie() {
  return (await cookies()).get(referralParameter)?.value;
}
