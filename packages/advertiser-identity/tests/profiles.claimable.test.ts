import { describe, expect, test } from "vitest";
import { profileFixture } from "./profileFixtures";

describe("claimable advertiser profiles", () => {
  test("publishes a claimable profile without its source and assigns it to nobody", async () => {
    const { profiles, seedRecord } = profileFixture();
    const id = "claimable";
    seedRecord({
      id,
      claimable: true,
      source: { url: "https://example.com/padaria-macaense", checkedAt: 1000 },
      title: "Padaria Macaense",
      description: "",
      contacts: [{ number: "22999999999", isWhatsapp: true }],
      activityAreas: [{ categoryId: "servicos", subcategoryId: "alimentacao" }],
      revision: 1,
      createdAt: 1000,
      updatedAt: 1000,
    });

    expect(await profiles.listForUser("admin")).toEqual([]);
    expect(await profiles.readPublic({ id })).toEqual({
      id,
      title: "Padaria Macaense",
      description: "",
      contacts: [{ number: "22999999999", isWhatsapp: true }],
      activityAreas: [{ categoryId: "servicos", subcategoryId: "alimentacao" }],
      isClaimable: true,
    });
  });

  test("does not publish an ownerless record without coherent claimable evidence", async () => {
    const { profiles, seedRecord } = profileFixture();
    seedRecord({
      id: "orphan",
      title: "Registro órfão",
      description: "",
      contacts: [{ number: "22999999999", isWhatsapp: false }],
      activityAreas: [],
      revision: 1,
      createdAt: 1000,
      updatedAt: 1000,
    });

    expect(await profiles.readPublic({ id: "orphan" })).toBeNull();

    seedRecord({
      id: "malformed-claimable",
      claimable: true,
      source: { url: "not-a-url", checkedAt: 1000 },
      title: "Registro inválido",
      description: "",
      contacts: [{ number: "22999999999", isWhatsapp: false }],
      activityAreas: [],
      createdAt: 1000,
      updatedAt: 1000,
    });
    expect(await profiles.readPublic({ id: "malformed-claimable" })).toBeNull();

    seedRecord({
      id: "impossible",
      userId: "owner",
      claimable: true,
      source: { url: "https://example.com/impossible", checkedAt: 1000 },
      title: "Combinação impossível",
      description: "",
      contacts: [{ number: "22999999999", isWhatsapp: false }],
      activityAreas: [],
      createdAt: 1000,
      updatedAt: 1000,
    });
    expect(await profiles.readPublic({ id: "impossible" })).toBeNull();
    expect(await profiles.listForUser("owner")).toEqual([]);
    await expect(profiles.verifyOwnership({ id: "impossible", userId: "owner" }))
      .rejects.toThrow("Profile not found");
  });
});
