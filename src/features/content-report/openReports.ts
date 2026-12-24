import { cache } from "react";
import { forbidden, unauthorized } from "next/navigation";
import { connection } from "next/server";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { contentReports } from "@/packages/classifieds-api/contentReports";

async function requireAdministrator() {
  await connection();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!user.isAdmin) return forbidden();
}

export async function readOpenReports() {
  await requireAdministrator();
  return { groups: await contentReports.listOpen(), readAt: Date.now() };
}

/** For the menu of every administrative page: reads neither the reported content nor its copies. */
export const countOpenReports = cache(async () => {
  await requireAdministrator();
  return contentReports.countOpen();
});
