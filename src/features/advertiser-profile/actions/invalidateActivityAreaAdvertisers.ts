import { revalidateTag, updateTag } from "next/cache";
import type { ActivityArea } from "@tudomacae/advertiser-identity/model";
import {
  activityAreaAdvertisersTag,
  businessCatalogTaxonomyTag,
} from "./activityAreas";

function changedTags(areas: ActivityArea[]) {
  const tags = new Set(areas.map(activityAreaAdvertisersTag));
  return tags.size === 0 ? [] : [...tags, businessCatalogTaxonomyTag];
}

/** Server Actions only: the acting person also reads their own write. */
export function invalidateActivityAreaAdvertisers(areas: ActivityArea[]): void {
  for (const tag of changedTags(areas)) {
    revalidateTag(tag, "max");
    updateTag(tag);
  }
}

/** Route Handlers: Next refuses `updateTag` outside a Server Action, so listings refresh on the next read. */
export function expireActivityAreaAdvertisers(areas: ActivityArea[]): void {
  for (const tag of changedTags(areas)) revalidateTag(tag, "max");
}
