import type { Metadata } from "next";
import { connection } from "next/server";
import { AdminListSearch } from "@/features/admin-lists/AdminListSearch";
import { matchesSearch, parseListQuery } from "@/features/admin-lists/listQuery";
import { getAllAdvertiserProfiles } from "@/features/advertiser-profile/actions/getAllAdvertiserProfiles";
import { listAllAds } from "@/features/ads/actions/listAllAds";
import { AdminAdList } from "@/features/ads/components/AdminAdList";
import { getCategoriesLive } from "@/features/categories/actions/getCategories";
import { readOwnerEmails } from "@/features/users/actions/listAllUsers";

export const metadata: Metadata = { title: "Anúncios" };

export default async function AdminAdsPage({ searchParams }: PageProps<"/admin/anuncios">) {
  // The admin panel must always reflect live data, so it reads the
  // persistence uncached. That requires opting out of prerendering.
  await connection();
  const { search } = parseListQuery(await searchParams, []);
  const [ads, categories, profiles, ownerEmails] = await Promise.all([
    listAllAds(), getCategoriesLive(), getAllAdvertiserProfiles(), readOwnerEmails(),
  ]);
  const profileById = new Map(profiles.map(profile => [profile.id, profile]));

  const rows = ads.map((ad) => {
    const category = categories.find(c => c.id === ad.categoryId);
    const subcategory = category?.subcategories.find(
      s => s.id === ad.subcategoryId,
    );
    const advertiser = profileById.get(ad.advertiserProfileId);
    return {
      id: ad.id,
      title: ad.title,
      slug: ad.slug,
      status: ad.status,
      createdAt: ad.createdAt,
      categoryName: category?.name || "Sem categoria",
      subcategoryName: subcategory?.name || "Sem subcategoria",
      advertiser: advertiser && { id: advertiser.id, title: advertiser.title || "Sem título" },
      ownerEmail: ownerEmails.get(ad.userId),
      phones: (advertiser?.contacts ?? []).map(contact => contact.number),
    };
  })
    .filter(ad => matchesSearch(search, [ad.title, ad.advertiser?.title, ad.ownerEmail, ...ad.phones]))
    .toSorted((left, right) => right.createdAt - left.createdAt);

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold">Anúncios</h2>

      <AdminListSearch
        label="Título, anunciante, e-mail do dono ou telefone"
        search={search}
        summary={rows.length === 1 ? "1 anúncio" : `${rows.length} anúncios`}
      />

      <AdminAdList key={search} ads={rows} />
    </div>
  );
}
