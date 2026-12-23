import type { Metadata } from "next";
import { connection } from "next/server";
import type { AdvertiserProfileData } from "@tudomacae/advertiser-identity/model";
import type { AdData } from "@tudomacae/ads/types";
import type { Category } from "@tudomacae/categories/model";
import { ownerAccounts } from "@/components/admin-list/ownerAccount";
import { listAllAds } from "@/features/ads/actions/listAllAds";
import { AdminAdList, type AdminAd } from "@/features/ads/components/AdminAdList";
import { getAllAdvertiserProfiles } from "@/features/advertiser-profile/actions/getAllAdvertiserProfiles";
import { getCategoriesLive } from "@/features/categories/actions/getCategories";
import { listUsers } from "@/features/users/actions/listUsers";
import { contentModerationVisible } from "@/integrations/advertiser-identity/contentModerationVisibility";

export const metadata: Metadata = { title: "Anúncios na administração | Tudo Macaé" };

const contactNumbers = (profile: AdvertiserProfileData | undefined) => (profile?.contacts ?? []).map(contact => contact.number);

/** The names of an Ad's activity area, or what to show when the taxonomy no longer has it. */
function areaNames(ad: AdData, categories: Category[]) {
  const category = categories.find(({ id }) => id === ad.categoryId);
  const subcategory = category?.subcategories.find(({ id }) => id === ad.subcategoryId);
  return { categoryName: category?.name || "Sem categoria", subcategoryName: subcategory?.name || "Sem subcategoria" };
}

export default async function AdminAdsPage() {
  // The admin panel must always reflect live data, so it reads the
  // persistence uncached. That requires opting out of prerendering.
  await connection();
  const [ads, categories, profiles, users, canModerate] = await Promise.all([listAllAds(), getCategoriesLive(), getAllAdvertiserProfiles(), listUsers(), contentModerationVisible()]);
  const profilesById = new Map(profiles.map(profile => [profile.id, profile]));
  const ownerOf = ownerAccounts(users);

  const rows = ads.map((ad): AdminAd => {
    const profile = profilesById.get(ad.advertiserProfileId);
    const owner = ownerOf(profile?.userId ?? ad.userId);
    return {
      id: ad.id,
      title: ad.title,
      slug: ad.slug,
      status: ad.status,
      createdAt: ad.createdAt,
      hidden: Boolean(ad.moderation ?? ad.businessHidden),
      ...areaNames(ad, categories),
      phones: contactNumbers(profile),
      ...(profile ? { advertiser: { id: profile.id, title: profile.title } } : {}),
      ...(owner ? { owner } : {}),
    };
  });

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold">Anúncios</h2>

      <AdminAdList ads={rows} canModerate={canModerate} />
    </div>
  );
}
