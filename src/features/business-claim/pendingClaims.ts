import { cache } from "react";
import { connection } from "next/server";
import { businessClaims } from "@/packages/classifieds-api/businessClaims";

/** One Worker read per request, shared by the menu count, the panel and the queue; `readAt` dates the waiting times. */
export const readPendingClaims = cache(async () => {
  await connection();
  return { pending: await businessClaims.listPending(), readAt: Date.now() };
});

/** The queue, opened at one request. The Worker builds the same address in its e-mails. */
export function claimReviewPath(claimId: string) {
  return `/admin/reivindicacoes?pedido=${encodeURIComponent(claimId)}`;
}
