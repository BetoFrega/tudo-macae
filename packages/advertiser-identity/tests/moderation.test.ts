import { expect, test } from "vitest";
import { createModeration, ModerationError } from "../moderation";
import { admin, business, moderationFixture, owner } from "./moderationFixture";

test("hides with a reason, tells the owner once and keeps the first reason when repeated", async () => {
  const { state, dependencies } = moderationFixture();
  const moderation = createModeration(dependencies);

  expect(await moderation.hide(admin, { ...business, reason: " Golpe " })).toMatchObject({ changed: true, hidden: true, ads: ["ad-1", "ad-2"] });
  expect(await moderation.hide(admin, { ...business, reason: "Outro" })).toMatchObject({ changed: false, hidden: true, ads: ["ad-1", "ad-2"] });

  expect(state.target?.moderation).toEqual({ hiddenAt: 10, reason: "Golpe" });
  expect(state.audits).toEqual([{ operation: "hide", actorId: "admin", targetKind: "business", targetId: "oficina", title: "Oficina", reason: "Golpe", ownerNotified: true, at: 10 }]);
  expect(state.notices).toEqual([{ audience: "owner", ownerId: "owner", event: "hidden", reason: "Golpe", title: "Oficina", ...business }]);
});

test("a review request waits for an administrator, who may keep the content hidden or restore it", async () => {
  const { state, dependencies } = moderationFixture();
  const moderation = createModeration(dependencies);
  await expect(moderation.requestReview(owner, { ...business, message: "Volta" })).rejects.toMatchObject({ code: "not-hidden" });
  await moderation.hide(admin, { ...business, reason: "Golpe" });

  expect(await moderation.requestReview(owner, { ...business, message: "Sou eu" })).toMatchObject({ changed: true, hidden: true, ads: [] });
  await expect(moderation.requestReview(owner, { ...business, message: "De novo" })).rejects.toMatchObject({ code: "review-pending" });
  await moderation.keep(admin, { ...business, reason: "Falta prova" });
  expect(state.target?.moderation).toEqual({ hiddenAt: 10, reason: "Golpe" });
  await expect(moderation.keep(admin, { ...business, reason: "Falta prova" })).rejects.toMatchObject({ code: "changed" });
  await moderation.restore(admin, { ...business, reason: "Confirmado" });

  expect(state.target).not.toHaveProperty("moderation");
  expect(state.notices.map(notice => notice.event)).toEqual(["hidden", "review_requested", "kept", "restored"]);
});

test("a claimable Negócio has nobody to notify, and the audit says so", async () => {
  const { state, dependencies } = moderationFixture();
  delete state.target!.ownerId;
  await createModeration(dependencies).hide(admin, { ...business, reason: "Fechou" });
  expect(state.notices).toEqual([]);
  expect(state.audits[0]).toMatchObject({ ownerNotified: false });
});

test("refuses anyone but an administrator, a missing reason, a personal profile and a stranger's request", async () => {
  const { state, dependencies } = moderationFixture();
  const moderation = createModeration(dependencies);
  for (const decide of [moderation.hide, moderation.restore, moderation.keep])
    await expect(decide(owner, { ...business, reason: "Golpe" })).rejects.toMatchObject({ code: "forbidden" });
  await expect(moderation.hide(admin, { ...business, reason: " " })).rejects.toThrow("Informe o motivo.");
  await moderation.hide(admin, { ...business, reason: "Golpe" });
  await expect(moderation.requestReview({ uid: "stranger" }, { ...business, message: "Volta" })).rejects.toMatchObject({ code: "not-found" });
  state.target = { ...state.target!, personal: true };
  await expect(moderation.hide(admin, { ...business, reason: "Golpe" })).rejects.toBeInstanceOf(ModerationError);
  state.target = null;
  await expect(moderation.restore(admin, { ...business, reason: "Ok" })).rejects.toMatchObject({ code: "not-found" });
  expect(state.audits).toHaveLength(1);
});

test("nothing is decided when the Negócio's ads cannot be read", async () => {
  const { state, dependencies } = moderationFixture();
  dependencies.store.adsOf = async () => {
    throw new Error("D1 unavailable");
  };
  await expect(createModeration(dependencies).hide(admin, { ...business, reason: "Golpe" })).rejects.toThrow("D1 unavailable");
  expect(state.audits).toEqual([]);
});
