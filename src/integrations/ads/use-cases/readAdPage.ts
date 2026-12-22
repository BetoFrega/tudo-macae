import { publicAdDiscovery } from "@/integrations/ads/publicDiscoveryProduction";
import { transformAdWithImages } from "@/features/ads/utils/adTransformations";

export async function readAdPage(input: Parameters<typeof publicAdDiscovery.read>[0]) {
  const page = await publicAdDiscovery.read(input);
  return { ...page, items: page.items.map(transformAdWithImages) };
}
