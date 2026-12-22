import { cacheLife, cacheTag } from "next/cache";
import { publicAdDiscovery } from "@/integrations/ads/publicDiscoveryProduction";
import { readAdPage } from "@/integrations/ads/use-cases/readAdPage";

async function cachedPage(input: ReturnType<typeof publicAdDiscovery.canonical>) {
  "use cache";
  cacheLife("minutes");
  if (input.scope.kind === "profile") cacheTag(`ads-by-profile-${input.scope.profileId}`);
  return readAdPage(input);
}

export async function listAdsByProfilePage(profileId: string, cursor?: unknown) {
  const input = publicAdDiscovery.canonical({ scope: { kind: "profile", profileId }, cursor });
  return input.after ? readAdPage(input) : cachedPage(input);
}
