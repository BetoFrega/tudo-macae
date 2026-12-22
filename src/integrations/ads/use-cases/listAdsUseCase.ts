import { publicAdDiscovery } from "@/integrations/ads/publicDiscoveryProduction";
import type { AdWithImages } from "@/features/ads/utils/adTransformations";
import { readAdPage } from "./readAdPage";

export type Ad = AdWithImages;

export async function listAdsUseCase(params?: {
  maximumResults?: number;
}): Promise<Ad[]> {
  const page = await readAdPage(publicAdDiscovery.canonical({
    scope: { kind: "all" },
    ...(params?.maximumResults === undefined ? {} : { limit: params.maximumResults }),
  }));
  return page.items;
}
