import { expect, test } from "vitest";
import { createClassifiedsPersistence, createClassifiedsCapabilities } from "../classifieds";
import { now, profile, save, adminActor, ownerActor, classifiedsDatabase } from "./classifiedsRuntimeHarness";
import type { BusinessClaimPhotoStore } from "@tudomacae/advertiser-identity/businessClaim";
import { createBusinessClaimReminders } from "@tudomacae/advertiser-identity/businessClaimReminder";
import { businessClaimReminderMail } from "../lib/businessClaimMail";
import { createClassifiedsBusinessClaimReminderStore } from "../lib/db/classifiedsBusinessClaims";
import { businessClaimContestsReleased, businessClaimPhotosReleased } from "../lib/businessClaimRelease";

const claimable = () => {
  const { userId: _, ...body } = profile("business").body;
  return { kind: "profile", id: "business", body: { ...body, claimable: true, source: { url: "https://source.test/business", checkedAt: now } } };
};

test("a reviewed claim moves the claimable Business to its owner once, with audit and claim event", async () => {
  await save(claimable());
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const events: unknown[] = [];
  const mails: { to: string; subject: string; text: string }[] = [];
  let sequence = 0;
  const dependencies = { persistence, correlationId: "claim", now: () => now, newId: () => `claim-${++sequence}`, recordOfferEvent: (event: unknown) => events.push(event),
    sendMail: async (mail: { to: string; subject: string; text: string }) => {
      mails.push(mail);
    }, publicOrigin: "https://tudomacae.test", administratorEmails: async () => ["a@tudomacae.test", "b@tudomacae.test"] };
  const owner = createClassifiedsCapabilities({ ...dependencies, actor: { ...ownerActor, email: "owner@example.test" } });
  const rival = createClassifiedsCapabilities({ ...dependencies, actor: { ...ownerActor, uid: "rival", email: "rival@example.test" } });
  const admin = createClassifiedsCapabilities({ ...dependencies, actor: adminActor });
  const submission = { businessId: "business", responsibleName: "Ana", cnpj: "11.222.333/0001-81", operationId: "submit" };

  expect(await owner.write("claims.submit", submission)).toEqual({ status: "pending", submittedAt: now });
  expect(await owner.write("claims.submit", submission)).toEqual({ status: "pending", submittedAt: now });
  // Each new request reaches every administrator once; a repeated submission is not a new request.
  expect(mails.map(mail => [mail.to, mail.subject])).toEqual([
    ["a@tudomacae.test", "Novo pedido para assumir Negócio"],
    ["b@tudomacae.test", "Novo pedido para assumir Negócio"],
  ]);
  expect(mails[0]!.text).toContain("https://tudomacae.test/admin/reivindicacoes#pedido-business");
  expect(mails[0]!.text).not.toContain("owner@example.test");
  await rival.write("claims.submit", { ...submission, operationId: "rival-submit" });
  expect(mails).toHaveLength(4);
  mails.length = 0;
  await expect(owner.read("claims.pending", {})).rejects.toMatchObject({ outcome: "authorization" });
  const [pending] = await admin.read("claims.pending", {}) as { businessId: string; revision: number; claims: { id: string; claimantId: string; evidence: { cnpj: string } }[] }[];
  expect(pending).toMatchObject({ businessId: "business", title: "Negócio", revision: 2, phones: expect.any(Array), claims: [{ claimantId: "owner", claimantEmail: "owner@example.test", evidence: { cnpj: "11222333000181" } }, { claimantId: "rival" }] });

  const review = { businessId: "business", claimId: pending!.claims[0]!.id, expectedRevision: 2, operationId: "approve", outcome: "approved", verification: "published_contact_call" };
  expect(await admin.write("claims.review", review)).toEqual({ revision: 3, status: "approved" });
  expect(await admin.write("claims.review", review)).toEqual({ revision: 3, status: "approved" });

  const stored = await persistence.read("profile", "business");
  expect(stored?.body).toMatchObject({ userId: "owner", identityType: "business", revision: 2, updatedAt: now });
  expect(stored?.body).not.toHaveProperty("claimable");
  expect(stored?.body).not.toHaveProperty("source");
  expect(await owner.read("profiles.mine", null)).toEqual([expect.objectContaining({ id: "business" })]);
  expect(await rival.read("claims.own", { businessId: "business" })).toMatchObject({ claimable: false, claim: { status: "rejected" } });
  expect(await admin.read("claims.pending", {})).toEqual([]);
  expect(events).toEqual([{ name: "business_claimed", actorId: "owner", identityId: "business", identityType: "business" }]);
  expect(mails.map(mail => [mail.to, mail.subject])).toEqual([
    ["owner@example.test", "Você agora administra Negócio no Tudo Macaé"],
    ["rival@example.test", "Seu pedido para assumir Negócio não foi aprovado"],
  ]);
  expect(mails[0]!.text).toContain("https://tudomacae.test/minha-conta/negocios/business/assumido");
  const audits = await persistence.page({ kind: "audit", namespace: "business_claim_review" });
  expect(audits.items.map(item => item.body)).toEqual([expect.objectContaining({ actorId: "admin", claimantId: "owner", outcome: "approved", verification: "published_contact_call" })]);
});

test("a claim with photos waits for its own release, keeps the bytes out of D1 and shows them only to an administrator", async () => {
  await save({ ...claimable(), id: "photo-business" });
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const objects = new Map<string, Uint8Array>();
  const claimPhotos: BusinessClaimPhotoStore = {
    put: async (key, bytes) => {
      objects.set(key, bytes);
    },
    get: async key => objects.has(key) ? { bytes: objects.get(key)!, mimeType: "image/jpeg" } : null,
    delete: async (key) => {
      objects.delete(key);
    },
  };
  let photosReleased = false;
  const dependencies = { persistence, correlationId: "photo-claim", now: () => now, claimPhotos, claimPhotosReleased: async () => photosReleased };
  const owner = createClassifiedsCapabilities({ ...dependencies, actor: { ...ownerActor, email: "owner@example.test" } });
  const admin = createClassifiedsCapabilities({ ...dependencies, actor: adminActor });
  const photo = btoa(String.fromCharCode(0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3));
  const submission = { businessId: "photo-business", responsibleName: "Ana", photos: [photo], operationId: "photo-submit" };

  await expect(owner.write("claims.submit", submission)).rejects.toMatchObject({ outcome: "unavailable" });
  photosReleased = true;
  expect(await owner.write("claims.submit", submission)).toEqual({ status: "pending", submittedAt: now });

  const pending = (await admin.read("claims.pending", {}) as { businessId: string; claims: { id: string; evidence: { kind: string; photos: { id: string }[] } }[] }[])
    .find(entry => entry.businessId === "photo-business")!;
  const claim = pending.claims[0]!;
  expect(claim.evidence).toEqual({ kind: "photos", photos: [{ id: expect.any(String), mimeType: "image/jpeg" }] });
  const reference = { businessId: "photo-business", claimId: claim.id, photoId: claim.evidence.photos[0]!.id };
  expect(await admin.read("claims.photo", reference)).toEqual({ mimeType: "image/jpeg", base64: photo });
  await expect(owner.read("claims.photo", reference)).rejects.toMatchObject({ outcome: "authorization" });
  const receipts = await (await classifiedsDatabase()).prepare("SELECT * FROM classifieds_receipts").all();
  expect(JSON.stringify(receipts.results)).not.toContain(photo);
});

test("photo claims open only while the photo flag is on", async () => {
  const flags = (values: Record<string, boolean | "error">) => ({
    getBooleanDetails: async (key: string, fallback: boolean) => values[key] === "error" ? { value: fallback, errorCode: "GENERAL" } : { value: values[key] ?? fallback },
  });
  expect(await businessClaimPhotosReleased(flags({ "business-claim-photo": true }))).toBe(true);
  expect(await businessClaimPhotosReleased(flags({}))).toBe(false);
  expect(await businessClaimPhotosReleased(flags({ "business-claim-photo": "error" }))).toBe(false);
  expect(await businessClaimPhotosReleased(undefined)).toBe(false);
});

test("a contest of a transferred Business notifies its owner and moves it only after a call to the phones it published before", async () => {
  await save({ ...claimable(), id: "contest-business" });
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const mails: { to: string; subject: string }[] = [];
  let contestsReleased = false;
  let sequence = 0;
  const dependencies = { persistence, correlationId: "contest", now: () => now, newId: () => `contest-${++sequence}`, claimContestsReleased: async () => contestsReleased,
    sendMail: async (mail: { to: string; subject: string }) => {
      mails.push(mail);
    }, publicOrigin: "https://tudomacae.test", administratorEmails: async () => ["a@tudomacae.test"] };
  const owner = createClassifiedsCapabilities({ ...dependencies, actor: { ...ownerActor, email: "owner@example.test" } });
  const rival = createClassifiedsCapabilities({ ...dependencies, actor: { ...ownerActor, uid: "rival", email: "rival@example.test" } });
  const admin = createClassifiedsCapabilities({ ...dependencies, actor: adminActor });
  const visitor = createClassifiedsCapabilities(dependencies);
  const pendingOf = async () => (await admin.read("claims.pending", {}) as { businessId: string; revision: number; claims: { id: string }[]; contest?: unknown }[]).find(entry => entry.businessId === "contest-business")!;

  await owner.write("claims.submit", { businessId: "contest-business", responsibleName: "Ana", cnpj: "11.222.333/0001-81", operationId: "contest-claim" });
  const claim = await pendingOf();
  await admin.write("claims.review", { businessId: "contest-business", claimId: claim.claims[0]!.id, expectedRevision: claim.revision, operationId: "contest-approve", outcome: "approved", verification: "cnpj_registry_match" });
  expect(await visitor.read("claims.contestable", { businessId: "contest-business" })).toEqual({ contestable: true });

  const contest = { businessId: "contest-business", responsibleName: "Bia", cnpj: "11.222.333/0001-81", operationId: "contest-submit" };
  await expect(rival.write("claims.submit", contest)).rejects.toMatchObject({ outcome: "not_claimable" });
  contestsReleased = true;
  mails.length = 0;
  expect(await rival.write("claims.submit", contest)).toEqual({ status: "pending", submittedAt: now });
  expect(mails.map(mail => [mail.to, mail.subject])).toEqual([
    ["owner@example.test", "Alguém pediu para assumir Negócio no Tudo Macaé"],
    ["a@tudomacae.test", "Nova contestação de Negócio"],
  ]);
  expect((await persistence.read("profile", "contest-business"))?.body).toMatchObject({ userId: "owner" });

  const pending = await pendingOf();
  expect(pending.contest).toEqual({ ownerEmail: "owner@example.test", publishedPhones: ["(22) 99999-9999"] });
  const review = { businessId: "contest-business", claimId: pending.claims[0]!.id, expectedRevision: pending.revision, operationId: "contest-review", outcome: "approved" };
  await expect(admin.write("claims.review", { ...review, verification: "cnpj_registry_match" })).rejects.toMatchObject({ outcome: "validation" });
  mails.length = 0;
  expect(await admin.write("claims.review", { ...review, verification: "published_contact_call" })).toMatchObject({ status: "approved" });

  expect((await persistence.read("profile", "contest-business"))?.body).toMatchObject({ userId: "rival", identityType: "business" });
  expect(mails.map(mail => [mail.to, mail.subject])).toEqual([
    ["rival@example.test", "Você agora administra Negócio no Tudo Macaé"],
    ["owner@example.test", "Negócio passou para outra conta no Tudo Macaé"],
  ]);
});

test("contests open only while the contest flag is on", async () => {
  const flags = (values: Record<string, boolean | "error">) => ({
    getBooleanDetails: async (key: string, fallback: boolean) => values[key] === "error" ? { value: fallback, errorCode: "GENERAL" } : { value: values[key] ?? fallback },
  });
  expect(await businessClaimContestsReleased(flags({ "business-claim-contest": true }))).toBe(true);
  expect(await businessClaimContestsReleased(flags({ "business-claim-contest": "error" }))).toBe(false);
  expect(await businessClaimContestsReleased(undefined)).toBe(false);
});

test("a request is kept when the administrators cannot be looked up, and the failure is reported", async () => {
  await save({ ...claimable(), id: "unannounced-business" });
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const warnings: string[] = [];
  const warn = console.warn;
  console.warn = (line: string) => warnings.push(line);
  try {
    const owner = createClassifiedsCapabilities({ persistence, correlationId: "unannounced", now: () => now, newId: () => "unannounced-claim",
      sendMail: async () => undefined, publicOrigin: "https://tudomacae.test", administratorEmails: async () => { throw new Error("D1 unavailable"); },
      actor: { ...ownerActor, email: "owner@example.test" } });
    expect(await owner.write("claims.submit", { businessId: "unannounced-business", responsibleName: "Ana", cnpj: "11.222.333/0001-81", operationId: "unannounced" })).toEqual({ status: "pending", submittedAt: now });
  }
  finally {
    console.warn = warn;
  }
  expect(warnings.map(line => JSON.parse(line))).toEqual([expect.objectContaining({ event: "business_claim_notice_failed", count: 1 })]);
});

test("concurrent runs send one daily reminder, which links each waiting request", async () => {
  await save({ ...claimable(), id: "reminded-business" });
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const submittedAt = Date.UTC(2026, 11, 21, 12);
  const owner = createClassifiedsCapabilities({ persistence, correlationId: "reminder", now: () => submittedAt, actor: { ...ownerActor, email: "owner@example.test" } });
  await owner.write("claims.submit", { businessId: "reminded-business", responsibleName: "Ana", cnpj: "11.222.333/0001-81", operationId: "reminded-claim" });
  const mails: ReturnType<typeof businessClaimReminderMail>[] = [];
  const reminders = createBusinessClaimReminders({
    store: createClassifiedsBusinessClaimReminderStore({ persistence, now: () => submittedAt }),
    administratorEmails: async () => ["a@tudomacae.test"], isTestAccount: () => false,
    send: async (to, waiting) => {
      mails.push(businessClaimReminderMail(to, waiting.filter(entry => entry.businessId === "reminded-business"), "https://tudomacae.test"));
    },
  });
  const due = submittedAt + 48 * 60 * 60 * 1000;

  const runs = await Promise.all([reminders.sendDue(due), reminders.sendDue(due)]);
  expect(runs.map(run => run.sent).sort()).toEqual([0, 1]);
  expect(await reminders.sendDue(due + 60 * 60 * 1000)).toMatchObject({ sent: 0 });
  expect(mails).toHaveLength(1);
  expect(mails[0]).toMatchObject({ to: "a@tudomacae.test", subject: "Negócio espera a sua decisão há 2 dias" });
  expect(mails[0]!.text).toContain("https://tudomacae.test/admin/reivindicacoes#pedido-reminded-business");
  expect(JSON.stringify(mails)).not.toContain("owner@example.test");
  expect(await reminders.sendDue(due + 24 * 60 * 60 * 1000)).toMatchObject({ sent: 1 });
});
