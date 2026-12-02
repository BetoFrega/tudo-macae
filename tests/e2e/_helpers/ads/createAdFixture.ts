import { confirmDisposableEmail } from "../../../_helpers/auth/helpers/verificationAccounts";
import { getAdUseCase } from "@/integrations/ads/use-cases/getAdUseCase";
import type { AdProfileFixture } from "../advertiser-profile/ad-profile-test-utils";
import type { UserCredentials } from "../auth/auth-test-utils";
import type { CategorySubcategoryFixture } from "../categories/categories-test-utils";
import { classifiedsFixtureClient } from "./classifiedsFixtureClient";
import { createAdRecordFixture } from "./publicationFixtures";

/**
 * An ad written by its owner through the API Worker, before the test's first public read.
 * The form and the public cache refresh after it are journeys of their own
 * (`ads/create-new-ad.spec.ts`, `ads/ad-status.spec.ts`).
 */
export async function createAdFixture(
  owner: UserCredentials,
  category: CategorySubcategoryFixture,
  profile: AdProfileFixture,
  content: { title: string; text: string },
  active: boolean,
) {
  await confirmDisposableEmail(owner.email);
  const { id } = await createAdRecordFixture(owner, {
    advertiserProfileId: profile.id,
    categoryId: category.category.id,
    subcategoryId: category.subcategory.id,
    ...content,
  });
  if (!active) await (await classifiedsFixtureClient(owner)).write("ads.status", { id, status: "paused" });
  const ad = await getAdUseCase({ id });
  if (!ad) throw new Error("Created ad fixture could not be resolved.");
  return ad;
}
