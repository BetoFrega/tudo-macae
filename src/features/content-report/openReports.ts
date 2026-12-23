import { cache } from "react";
import { connection } from "next/server";
import { contentReports } from "@/packages/classifieds-api/contentReports";

/** One Worker read per request, shared by the menu count and the queue. */
export const readOpenReports = cache(async () => {
  await connection();
  return { groups: await contentReports.listOpen(), readAt: Date.now() };
});
