"use server";

import { z } from "zod";
import type { OfferNoticeResult } from "@tudomacae/advertiser-identity/businessOfferNotice";
import { businessPointsStoreVisible } from "@/integrations/advertiser-identity/businessPointsStoreVisibility";
import { businessOfferNotices } from "@/packages/classifieds-api/businessOfferNotices";

const input = z.object({ adId: z.string().min(1).max(128), idempotencyKey: z.uuid() });

/** The Worker charges and enforces the price and the weekly limit; repeating `idempotencyKey` never charges twice. */
export async function sendOfferNotice(adId: string, idempotencyKey: string): Promise<OfferNoticeResult | { outcome: "error" }> {
  const parsed = input.safeParse({ adId, idempotencyKey });
  if (!parsed.success || !await businessPointsStoreVisible()) return { outcome: "error" };
  try {
    return await businessOfferNotices.send(parsed.data);
  }
  catch {
    return { outcome: "error" };
  }
}
