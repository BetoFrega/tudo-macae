import { strict as assert } from "node:assert";
import type { createModeration } from "../moderation";
import { admin, business, golpe, moderationFixture, owner } from "./moderationFixture";

export async function run(module: { createModeration: typeof createModeration }) {
  const { state, dependencies } = moderationFixture();
  const moderation = module.createModeration(dependencies);
  assert.equal((await moderation.hide(admin, { ...business, ...golpe })).hidden, true);
  assert.equal((await moderation.requestReview(owner, { ...business, message: "Sou eu" })).hidden, true);
  assert.equal((await moderation.keep(admin, { ...business, reason: "Sem prova" })).hidden, true);
  assert.equal((await moderation.restore(admin, { ...business, reason: "Confirmado" })).hidden, false);
  assert.deepEqual(state.audits.map(audit => audit.operation), ["hide", "request_review", "keep", "restore"]);
}
