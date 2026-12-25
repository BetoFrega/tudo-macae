import test from "@playwright/test";
import { createAdFixture } from "./createAdFixture";
import { createAdThroughApp } from "./createAdThroughApp";
import type { AdData } from "@tudomacae/ads/types";
import { deleteAdFixture } from "../../../_helpers/auth/db/deleteFixtureDocuments";
import type { AdProfileFixture } from "../advertiser-profile/ad-profile-test-utils";
import type { UserCredentials } from "../auth/auth-test-utils";
import type { CategorySubcategoryFixture } from "../categories/categories-test-utils";
import type { UserSidebar } from "../fixtures/POMs/UserSidebar";
import { makeRandomString } from "../../../_helpers/makeRandomString";
import { AdDetailsPage } from "./POMs/AdDetailsPage";
import { CreateAdPage } from "./POMs/CreateAdPage";
import { EditAdPage } from "./POMs/EditAdPage";
import { MyAdsPage } from "./POMs/MyAdsPage";

export const adsTest = test.extend<{
  createAdPage: CreateAdPage;
  editAdPage: EditAdPage;
  adDetailsPage: AdDetailsPage;
  myAdsPage: MyAdsPage;
  // deps
  userCredentials: UserCredentials;
  anotherUserCredentials: UserCredentials;
  adProfileFixture: AdProfileFixture;
  categoryFixture: CategorySubcategoryFixture;
  userSidebar: UserSidebar;
  // options
  /** Publish `adFixture` through the form, whose cache refresh puts it in `/` and category listings already read. */
  adFixtureInPublicListings: boolean;
  // fixtures
  adFixture: AdData;
  pausedAdFixture: AdData;
}>({
  adFixtureInPublicListings: [false, { option: true }],
  createAdPage: async ({ page }, use) => {
    await use(new CreateAdPage(page));
  },
  editAdPage: async ({ page }, use) => {
    await use(new EditAdPage(page));
  },
  adDetailsPage: async ({ page }, use) => {
    await use(new AdDetailsPage(page));
  },
  myAdsPage: async ({ page, userSidebar }, use) => {
    await use(new MyAdsPage(page, userSidebar));
  },
  adFixture: async (
    { browser, adFixtureInPublicListings, userCredentials, adProfileFixture, categoryFixture }, use,
  ) => {
    const ad = await test.step("ad-fixture: prepare active", () => adFixtureInPublicListings
      ? createAdThroughApp(browser, userCredentials, categoryFixture, adProfileFixture, adContent(), true)
      : createAdFixture(userCredentials, categoryFixture, adProfileFixture, adContent(), true));
    try {
      await use(ad);
    }
    finally {
      await test.step("ad-fixture: delete", () => deleteAdFixture(ad.id));
    }
  },
  pausedAdFixture: async (
    { userCredentials, adProfileFixture, categoryFixture }, use,
  ) => {
    const ad = await test.step("ad-fixture: prepare paused", () => createAdFixture(userCredentials, categoryFixture, adProfileFixture, adContent(), false));
    try {
      await use(ad);
    }
    finally {
      await test.step("ad-fixture: delete", () => deleteAdFixture(ad.id));
    }
  },
});

/** The long word and the e-mail address are wider than a phone at 200% text, so a page that doesn't break them scrolls sideways. */
function adContent() {
  return {
    title: `Test Ad Title Eletrodomésticos - ${makeRandomString()}`,
    text: `This is a test ad - ${makeRandomString()} atendimento.eletrodomesticos@example.com`,
  };
}
