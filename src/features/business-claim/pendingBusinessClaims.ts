import { cache } from "react";
import { businessClaims } from "@/packages/classifieds-api/businessClaims";

/** One read per request serves the menu count, the dashboard and the queue; `readAt` dates how long each request has waited. */
export const readPendingBusinessClaims = cache(async () => ({ pending: await businessClaims.listPending(), readAt: Date.now() }));

/** The fragment the queue, the dashboard and the administrators' e-mails share. */
export const pendingClaimAnchor = (businessId: string) => `pedido-${businessId}`;
