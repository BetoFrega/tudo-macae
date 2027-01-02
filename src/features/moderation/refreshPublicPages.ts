import { revalidatePath, updateTag } from "next/cache";
import { adListingTags } from "@tudomacae/ads";
import { identityDeletionCacheTag } from "@tudomacae/advertiser-identity/identityDeletion";
import type { ModerationResult } from "@tudomacae/advertiser-identity/moderation";
import { invalidateActivityAreaAdvertisers } from "@/features/advertiser-profile/actions/invalidateActivityAreaAdvertisers";

/** A Negócio leaves or returns with its ads, so every public listing of either is refreshed. */
export function refreshPublicPages(result: ModerationResult) {
  const tags = ["ads", ...result.ads.map(id => `ad-${id}`), ...(result.profileId ? [`ads-by-profile-${result.profileId}`] : [])];
  if (result.kind === "business") tags.push(identityDeletionCacheTag, `advertiser-profile-${result.id}`);
  else tags.push(...adListingTags(...result.areas));
  for (const tag of tags) updateTag(tag);
  if (result.kind === "business") invalidateActivityAreaAdvertisers(result.areas);
  revalidatePath("/");
}
