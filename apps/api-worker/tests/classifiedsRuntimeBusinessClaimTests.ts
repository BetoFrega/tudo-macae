import { createHmac } from "node:crypto";
import { expect, test } from "vitest";
import { createClassifiedsPersistence, createClassifiedsCapabilities } from "../classifieds";
import { now, profile, save, adminActor, ownerActor, classifiedsDatabase } from "./classifiedsRuntimeHarness";
import type { BusinessClaimPhotoStore } from "@tudomacae/advertiser-identity/businessClaim";
import { createClassifiedsBusinessClaimReminders } from "../lib/classifiedsBusinessClaimReminders";
import { businessClaimContestsReleased, businessClaimPhotosReleased } from "../lib/businessClaimRelease";
import { serveWhatsappWebhook } from "../lib/whatsappWebhook";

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
  expect(mails[0]!.text).toContain("https://tudomacae.test/admin/reivindicacoes?pedido=claim-1");
  expect(mails[0]!.text).not.toContain("owner@example.test");
  await rival.write("claims.submit", { ...submission, operationId: "rival-submit" });
  expect(mails).toHaveLength(4);
  mails.length = 0;
  await expect(owner.read("claims.pending", {})).rejects.toMatchObject({ outcome: "authorization" });
  const [pending] = await admin.read("claims.pending", {}) as { businessId: string; revision: number; claims: { id: string; claimantId: string; evidence: { cnpj: string } }[] }[];
  expect(pending).toMatchObject({ businessId: "business", title: "Negócio", revision: 2, claims: [{ claimantId: "owner", claimantEmail: "owner@example.test", evidence: { cnpj: "11222333000181" } }, { claimantId: "rival" }] });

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
  expect(events).toEqual([{ name: "business_claimed", actorId: "owner", identityId: "business", identityType: "business", method: "review" }]);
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

test("an undecided request reminds each administrator once per day, and the next run retries when every message failed", async () => {
  const hour = 60 * 60 * 1000;
  const submittedAt = Date.parse("2026-12-20T15:00:00.000Z");
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  let sequence = 0;
  for (const [id, email] of [["reminded-business", "owner@example.test"], ["journey-business", "jornada@tests.tudomacae.com.br"]] as const) {
    await save({ ...claimable(), id });
    const claimant = createClassifiedsCapabilities({ persistence, correlationId: "remind", now: () => submittedAt, newId: () => `remind-${++sequence}`, actor: { ...ownerActor, email } });
    await claimant.write("claims.submit", { businessId: id, responsibleName: "Ana", cnpj: "11.222.333/0001-81", operationId: `submit-${id}` });
  }
  const mails: { to: string; text: string }[] = [];
  const failures: number[] = [];
  let failing: string[] = [];
  const remind = (now: number) => createClassifiedsBusinessClaimReminders({
    persistence, now, publicOrigin: "https://tudomacae.test", administratorEmails: async () => ["a@tudomacae.test", "b@tudomacae.test"], reportFailed: count => failures.push(count),
    sendMail: async (mail) => {
      if (failing.includes(mail.to)) throw new Error("rejected");
      mails.push(mail);
    },
  }).sendDue(now);
  const nextDay = submittedAt + 24 * hour;

  expect(await remind(nextDay - 1)).toEqual({ reminded: 0 });
  failing = ["a@tudomacae.test", "b@tudomacae.test"];
  await expect(remind(nextDay)).rejects.toThrow("No administrator received the reminder");
  failing = ["b@tudomacae.test"];
  expect(await remind(nextDay + hour)).toEqual({ reminded: 1 });
  expect(failures).toEqual([1]);
  failing = [];
  expect(await remind(nextDay + 2 * hour)).toEqual({ reminded: 0 });
  expect(mails.map(mail => mail.to)).toEqual(["a@tudomacae.test"]);
  expect(mails[0]!.text).toContain("Pedido de Negócio, há 1 dia\nhttps://tudomacae.test/admin/reivindicacoes?pedido=remind-1");
  expect(mails[0]!.text).not.toContain("owner@example.test");

  // 07:00 in Macaé is too early; 08:00 opens the next day's reminder, which overlapping runs send once.
  expect(await remind(Date.parse("2026-12-22T10:00:00.000Z"))).toEqual({ reminded: 0 });
  mails.length = 0;
  const runs = await Promise.all([remind(Date.parse("2026-12-22T11:00:00.000Z")), remind(Date.parse("2026-12-22T11:00:00.000Z"))]);
  expect(runs.map(run => run.reminded).sort()).toEqual([0, 1]);
  expect(mails.map(mail => mail.to)).toEqual(["a@tudomacae.test", "b@tudomacae.test"]);
});

test("the WhatsApp path is measured without phones, and its release and settings close it", async () => {
  await save(claimable(), { kind: "category", id: "category", body: { name: "Serviços", slug: "servicos", order: 1, isActive: true } },
    { kind: "subcategory", namespace: "category", id: "subcategory", body: { categoryId: "category", name: "Pintura", slug: "pintura", order: 1, isActive: true } });
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const events: unknown[] = [];
  const as = (uid: string, receiver: string | undefined = "552231880088") => createClassifiedsCapabilities({ persistence, correlationId: "claim", now: () => now,
    recordOfferEvent: event => events.push(event), whatsappReceiver: async () => receiver, actor: { ...ownerActor, uid, email: `${uid}@example.test` } });
  const reference = { businessId: "business" };
  const submission = { ...reference, responsibleName: "Ana", cnpj: "11.222.333/0001-81" };

  // `undefined` would pick the default, so the closed composition names its own reader.
  const closed = createClassifiedsCapabilities({ persistence, correlationId: "claim", now: () => now, whatsappReceiver: async () => undefined, actor: { ...ownerActor, email: "owner@example.test" } });
  expect([await closed.read("claims.whatsapp", reference), await closed.write("claims.whatsapp.start", reference)]).toEqual([null, null]);

  await as("owner").write("claims.whatsapp.start", reference);
  await as("owner").write("claims.whatsapp.start", reference);
  await as("rival").write("claims.submit", { ...submission, operationId: "rival" });
  await as("third").write("claims.whatsapp.start", reference);
  await as("third").write("claims.submit", { ...submission, operationId: "third" });
  await as("third").write("claims.submit", { ...submission, operationId: "third-again" });

  const common = { identityId: "business", identityType: "business" };
  expect(events).toEqual([
    { ...common, name: "business_claim_whatsapp_started", actorId: "owner" },
    { ...common, name: "business_claim_review_requested", actorId: "rival", reason: "other_proof" },
    { ...common, name: "business_claim_whatsapp_started", actorId: "third" },
    { ...common, name: "business_claim_whatsapp_suspended", actorId: "third", reason: "competing_claim" },
    { ...common, name: "business_claim_review_requested", actorId: "third", reason: "competing_claim" },
  ]);
});

test("the webhook does not exist without its settings and drops deliveries while the release is off", async () => {
  await save(claimable());
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "1" }, messages: [{ type: "text", from: "5522999999999", text: { body: "TM-0000000000000000-00000000" } }] } }] }] });
  const signature = `sha256=${createHmac("sha256", "secret").update(body).digest("hex")}`;
  const deliver = (env: object) => serveWhatsappWebhook(new Request("https://api.test/api/whatsapp/webhook", { method: "POST", body, headers: { "x-hub-signature-256": signature } }), env as Env, {
    accounts: undefined as unknown as D1Database, recordOfferEvent: undefined, sendMail: async () => {},
    persistence: new Proxy({}, { get: () => {
      throw new Error("The delivery reached the records");
    } }) as ReturnType<typeof createClassifiedsPersistence>,
  });
  const configured = { WHATSAPP_APP_SECRET: "secret", WHATSAPP_VERIFY_TOKEN: "token", WHATSAPP_PHONE_NUMBER_ID: "1", WHATSAPP_RECEIVER_NUMBER: "552231880088" };
  const flag = (value: boolean) => ({ FLAGS: { getBooleanDetails: async () => ({ value }) } });

  expect((await deliver({ ...configured, WHATSAPP_APP_SECRET: undefined, ...flag(true) })).status).toBe(404);
  expect((await deliver({ ...configured, ...flag(false) })).status).toBe(200);
  await expect(deliver({ ...configured, ...flag(true) })).rejects.toThrow("The delivery reached the records");
});
