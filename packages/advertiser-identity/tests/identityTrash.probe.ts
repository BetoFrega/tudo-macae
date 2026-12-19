import { strict as assert } from "node:assert";
import type { createAdvertiserIdentityTrash, IdentityTrashSnapshot } from "../identityTrash";

export async function run(module: { createAdvertiserIdentityTrash: typeof createAdvertiserIdentityTrash }) {
  const snapshot: IdentityTrashSnapshot = {
    profile: { id: "profile", userId: "owner", title: "Perfil", description: "", createdAt: 1, updatedAt: 1 },
    ads: [{ id: "ad", status: "active" }],
  };
  const trash = module.createAdvertiserIdentityTrash({
    store: { async change(_id, decide) {
      const change = decide(snapshot);
      if (!change || !snapshot.profile) return;
      const { trashedAt: _previous, ...profile } = snapshot.profile;
      snapshot.profile = change.trashedAt === null ? profile : { ...profile, trashedAt: change.trashedAt };
      snapshot.ads = change.ads.map(ad => ({ id: ad.id, status: ad.status, ...(ad.trashRestoreStatus ? { trashRestoreStatus: ad.trashRestoreStatus } : {}) }));
    } },
    now: () => 1,
  });
  assert.equal((await trash.trash({ id: "profile", actorId: "owner" })).trashedAt, 1);
  assert.equal((await trash.restore({ id: "profile", actorId: "owner" })).trashedAt, null);
  assert.deepEqual(snapshot.ads, [{ id: "ad", status: "active" }]);
}
