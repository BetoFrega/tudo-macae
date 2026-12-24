import { cache } from "react";
import { forbidden, unauthorized } from "next/navigation";
import { connection } from "next/server";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { contentReports } from "@/packages/classifieds-api/contentReports";

/** One Worker read per request, shared by the menu count and the queue. */
export const readOpenReports = cache(async () => {
  await connection();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!user.isAdmin) return forbidden();
  return { groups: await contentReports.listOpen(), readAt: Date.now() };
});
