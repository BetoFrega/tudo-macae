import { cache } from "react";
import { connection } from "next/server";
import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { contentReports } from "@/packages/classifieds-api/contentReports";

export async function readOpenReports() {
  await connection();
  await requireAdministrator();
  return { groups: await contentReports.listOpen(), readAt: Date.now() };
}

/** For the menu of every administrative page: reads neither the reported content nor its copies. */
export const countOpenReports = cache(async () => {
  await connection();
  await requireAdministrator();
  return contentReports.countOpen();
});
