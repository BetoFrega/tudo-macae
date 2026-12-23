import { expect, test } from "vitest";
import { createModeration, ModerationError, withoutWithheldModeration } from "../moderation";
import { admin, business, golpe, moderationFixture, owner } from "./moderationFixture";

test("hides with a reason, tells the owner once and keeps the first reason when repeated", async () => {
  const { state, dependencies } = moderationFixture();
  const moderation = createModeration(dependencies);

  expect(await moderation.hide(admin, { ...business, rule: "misleading", reason: " Golpe " })).toMatchObject({ changed: true, hidden: true, ads: ["ad-1", "ad-2"] });
  expect(await moderation.hide(admin, { ...business, rule: "misleading", reason: "Outro" })).toMatchObject({ changed: false, hidden: true, ads: ["ad-1", "ad-2"] });

  expect(state.target?.moderation).toEqual({ hiddenAt: 10, ...golpe });
  expect(state.audits).toEqual([{ operation: "hide", actorId: "admin", targetKind: "business", targetId: "oficina", title: "Oficina", ...golpe, ownerNotified: true, at: 10 }]);
  expect(state.notices).toEqual([{ audience: "owner", ownerId: "owner", event: "hidden", ...golpe, title: "Oficina", ...business, auditId: "audit-1" }]);
});

test("a review request waits for an administrator, who may keep the content hidden or restore it", async () => {
  const { state, dependencies } = moderationFixture();
  const moderation = createModeration(dependencies);
  await expect(moderation.requestReview(owner, { ...business, message: "Volta" })).rejects.toMatchObject({ code: "not-hidden" });
  await moderation.hide(admin, { ...business, rule: "misleading", reason: "Golpe" });

  expect(await moderation.requestReview(owner, { ...business, message: "Sou eu" })).toMatchObject({ changed: true, hidden: true, ads: [] });
  await expect(moderation.requestReview(owner, { ...business, message: "De novo" })).rejects.toMatchObject({ code: "review-pending" });
  await moderation.keep(admin, { ...business, reason: "Falta prova" });
  expect(state.target?.moderation).toEqual({ hiddenAt: 10, ...golpe });
  await expect(moderation.keep(admin, { ...business, reason: "Falta prova" })).rejects.toMatchObject({ code: "changed" });
  await moderation.restore(admin, { ...business, reason: "Confirmado" });

  expect(state.target).not.toHaveProperty("moderation");
  expect(state.notices.map(notice => notice.event)).toEqual(["hidden", "review_requested", "kept", "restored"]);
});

test("a claimable Negócio has nobody to notify, and the audit says so", async () => {
  const { state, dependencies } = moderationFixture();
  delete state.target!.ownerId;
  await createModeration(dependencies).hide(admin, { ...business, rule: "misleading", reason: "Fechou" });
  expect(state.notices).toEqual([]);
  expect(state.audits[0]).toMatchObject({ ownerNotified: false });
});

test("refuses anyone but an administrator, a missing reason, a personal profile and a stranger's request", async () => {
  const { state, dependencies } = moderationFixture();
  const moderation = createModeration(dependencies);
  for (const decide of [moderation.hide, moderation.restore, moderation.keep])
    await expect(decide(owner, { ...business, ...golpe })).rejects.toMatchObject({ code: "forbidden" });
  await expect(moderation.hide(admin, { ...business, rule: "misleading", reason: " " })).rejects.toThrow("Informe o motivo.");
  await moderation.hide(admin, { ...business, rule: "misleading", reason: "Golpe" });
  await expect(moderation.requestReview({ uid: "stranger" }, { ...business, message: "Volta" })).rejects.toMatchObject({ code: "not-found" });
  state.target = { ...state.target!, personal: true };
  await expect(moderation.hide(admin, { ...business, rule: "misleading", reason: "Golpe" })).rejects.toBeInstanceOf(ModerationError);
  state.target = null;
  await expect(moderation.restore(admin, { ...business, reason: "Ok" })).rejects.toMatchObject({ code: "not-found" });
  expect(state.audits).toHaveLength(1);
});

test("a hide the law forbids telling reaches neither the owner's mail nor what the owner reads", async () => {
  const { state, dependencies } = moderationFixture();
  const moderation = createModeration(dependencies);
  await moderation.hide(admin, { ...business, ...golpe, withholdNotice: true });
  expect(withoutWithheldModeration([{ id: "oficina", moderation: state.target!.moderation }])).toEqual([{ id: "oficina" }]);
  await expect(moderation.requestReview(owner, { ...business, message: "Volta" })).rejects.toMatchObject({ code: "not-hidden" });
  await moderation.restore(admin, { ...business, reason: "Ordem encerrada" });
  expect(state.notices).toEqual([]);
  expect(state.audits.map(audit => [audit.operation, audit.ownerNotified, audit.noticeWithheld])).toEqual([["hide", false, true], ["restore", false, true]]);
});

test("a closed release refuses new hides, while hidden content is still reviewed and restored", async () => {
  const { state, dependencies } = moderationFixture();
  const moderation = createModeration(dependencies);
  await moderation.hide(admin, { ...business, ...golpe });
  dependencies.released = async () => false;
  await moderation.requestReview(owner, { ...business, message: "Sou eu" });
  await moderation.keep(admin, { ...business, reason: "Falta prova" });
  await moderation.restore(admin, { ...business, reason: "Confirmado" });
  await expect(moderation.hide(admin, { ...business, ...golpe })).rejects.toMatchObject({ code: "unavailable" });
  expect(state.target).not.toHaveProperty("moderation");
});

test("nothing is decided when the Negócio's ads cannot be read", async () => {
  const { state, dependencies } = moderationFixture();
  dependencies.store.adsOf = async () => {
    throw new Error("D1 unavailable");
  };
  await expect(createModeration(dependencies).hide(admin, { ...business, rule: "misleading", reason: "Golpe" })).rejects.toThrow("D1 unavailable");
  expect(state.audits).toEqual([]);
});
