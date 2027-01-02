import { cache } from "react";
import { connection } from "next/server";
import { businessTypeRequests } from "@/packages/classifieds-api/businessTypeRequests";

/** One Worker read per request, shared by the menu count and the panel. */
export const readPendingTypeRequests = cache(async () => {
  await connection();
  return businessTypeRequests.pending();
});
