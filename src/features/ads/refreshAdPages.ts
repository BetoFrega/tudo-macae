import { revalidatePath, updateTag } from "next/cache";
import { adListingTags } from "@tudomacae/ads";

interface AdPlacement {
  advertiserProfileId?: string | undefined;
  categoryId: string;
  subcategoryId: string;
}

/** Server Actions only. An ad that moves needs both placements, or the page it left keeps showing it. */
export function refreshAdPages(adId: string, ...placements: AdPlacement[]): void {
  const profileTags = placements.flatMap(({ advertiserProfileId }) => advertiserProfileId ? [`ads-by-profile-${advertiserProfileId}`] : []);
  for (const tag of new Set(["ads", `ad-${adId}`, ...profileTags, ...adListingTags(...placements)])) updateTag(tag);
  revalidatePath("/");
  revalidatePath("/minha-conta/anuncios");
  revalidatePath(`/anuncio/${adId}`);
}
