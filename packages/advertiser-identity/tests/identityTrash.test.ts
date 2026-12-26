import { describe, expect, test } from "vitest";
import { createAdvertiserIdentityTrash, identityTrashRetentionMs, type IdentityTrashChange, type IdentityTrashSnapshot } from "../identityTrash";

const day = 24 * 60 * 60 * 1000;

function fixture(snapshot: IdentityTrashSnapshot, now = 10) {
  const applied: (IdentityTrashChange | null)[] = [];
  const trash = createAdvertiserIdentityTrash({
    store: { async change(_id, decide) { applied.push(decide(snapshot)); } },
    now: () => now,
  });
  return { trash, applied };
}

const owned = { id: "profile", userId: "owner", title: "Oficina", description: "", createdAt: 1, updatedAt: 1 };

describe("identity trash", () => {
  test("pauses every ad and remembers its status so a restore brings the identity back as it was", async () => {
    const { trash, applied } = fixture({ profile: owned, ads: [{ id: "live", status: "active" }, { id: "held", status: "paused" }] });
    expect(await trash.trash({ id: " profile ", actorId: "owner" })).toEqual({ profileId: "profile", trashedAt: 10, purgeAt: 10 + 30 * day, ads: ["live", "held"], activityAreas: [] });
    expect(applied[0]).toEqual({ trashedAt: 10, purgeAt: 10 + identityTrashRetentionMs, ads: [
      { id: "live", status: "paused", trashRestoreStatus: "active" }, { id: "held", status: "paused", trashRestoreStatus: "paused" },
    ] });

    const restored = fixture({ profile: { ...owned, trashedAt: 10 }, ads: [{ id: "live", status: "paused", trashRestoreStatus: "active" }, { id: "held", status: "paused", trashRestoreStatus: "paused" }, { id: "new", status: "paused" }] }, 10 + 29 * day);
    expect(await restored.trash.restore({ id: "profile", actorId: "owner" })).toMatchObject({ trashedAt: null, purgeAt: null, ads: ["live", "held", "new"], activityAreas: [] });
    expect(restored.applied[0]?.ads).toEqual([{ id: "live", status: "active", trashRestoreStatus: null }, { id: "held", status: "paused", trashRestoreStatus: null }]);
  });

  test("repeating a trash or a restore changes nothing and reports the current state with every ad", async () => {
    const trashed = fixture({ profile: { ...owned, trashedAt: 5 }, ads: [{ id: "live", status: "paused", trashRestoreStatus: "active" }] });
    expect(await trashed.trash.trash({ id: "profile", actorId: "owner" })).toMatchObject({ trashedAt: 5, purgeAt: 5 + 30 * day, ads: ["live"] });
    expect(trashed.applied).toEqual([null]);
    const live = fixture({ profile: owned, ads: [{ id: "live", status: "active" }] });
    expect(await live.trash.restore({ id: "profile", actorId: "owner" })).toMatchObject({ trashedAt: null, ads: ["live"] });
    expect(live.applied).toEqual([null]);
  });

  test("refuses a restore once the 30 days are over", async () => {
    const { trash } = fixture({ profile: { ...owned, trashedAt: 10 }, ads: [] }, 10 + 30 * day);
    await expect(trash.restore({ id: "profile", actorId: "owner" })).rejects.toMatchObject({ reason: "not-found" });
  });

  test.each([
    ["another account", owned, "intruder"],
    ["a claimable Business", { id: "profile", title: "Oficina", description: "", claimable: true as const, source: { url: "https://example.com", checkedAt: 1 }, createdAt: 1, updatedAt: 1 }, "owner"],
    ["an absent profile", null, "owner"],
  ])("hides %s from the titular operations", async (_case, profile, actorId) => {
    const { trash } = fixture({ profile, ads: [] });
    await expect(trash.trash({ id: "profile", actorId })).rejects.toMatchObject({ reason: "not-found" });
    await expect(trash.restore({ id: "profile", actorId })).rejects.toMatchObject({ reason: "not-found" });
  });
});
