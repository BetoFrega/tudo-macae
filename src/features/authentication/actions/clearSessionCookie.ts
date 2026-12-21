"use server";

import { configuredAuthenticationClient } from "@tudomacae/authentication-client/server";
import { cookies } from "next/headers";
import { operationalContext } from "@/lib/operationalContext";

export async function clearSessionCookie() {
  const requestId = crypto.randomUUID();
  let statusClass = "unavailable";
  try {
    const cookieStore = await cookies();
    const credential = cookieStore.get("session")?.value;
    const response = await configuredAuthenticationClient().request(
      "/api/auth/sign-out",
      {
        body: {},
        headers: new Headers({ "x-request-id": requestId }),
        ...(credential ? { credential } : {}),
      },
    );
    statusClass = `${Math.floor(response.status / 100)}xx`;
    if (!response.ok) throw new Error("Session revocation refused");
    cookieStore.delete("session");
    cookieStore.delete("verification-refresh");
    return { success: true };
  }
  catch {
    console.error(
      JSON.stringify({
        event: "authentication.logout.failed",
        outcome: "failed",
        ...operationalContext(),
        route: "/api/auth/sign-out",
        requestId,
        statusClass,
      }),
    );
    return { success: false, error: "Failed to clear session" };
  }
}
