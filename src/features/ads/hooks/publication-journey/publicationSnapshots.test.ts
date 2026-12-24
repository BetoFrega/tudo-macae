import type { AdvertiserProfileData } from "@tudomacae/advertiser-identity/model";
import type { PendingAdPublication } from "@tudomacae/ads/client";
import { describe, expect, it } from "vitest";
import { savedJourneyState } from "./publicationSnapshots";

const publication: PendingAdPublication = {
  id: "draft-1", userId: "user-1", title: "Bicicleta", text: "Aro 29, revisada", categoryId: "cat", subcategoryId: "sub", createdAt: 1,
};
const complete = { id: "complete", title: "Loja", contacts: [{ number: "22999990000", isWhatsapp: true }] } as AdvertiserProfileData;
const incomplete = { id: "incomplete", title: "", contacts: [] as AdvertiserProfileData["contacts"] } as AdvertiserProfileData;

describe("savedJourneyState", () => {
  it.each([
    { profileId: "incomplete", published: false, step: "profile" },
    { profileId: "complete", published: false, step: "publication" },
    { profileId: "incomplete", published: true, step: "publication" },
  ])("resumes at $step with the $profileId profile when published is $published", ({ profileId, published, step }) => {
    expect(savedJourneyState({ ...publication, advertiserProfileId: profileId, published }, [complete, incomplete]))
      .toMatchObject({ step, locked: published, values: { advertiserProfileId: profileId } });
  });

  it.each([undefined, "removed"])("selects the first profile when the saved one is %s", (advertiserProfileId) => {
    expect(savedJourneyState({ ...publication, advertiserProfileId }, [complete, incomplete]).values.advertiserProfileId).toBe("complete");
  });
});
