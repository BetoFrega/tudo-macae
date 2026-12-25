import { expect, test } from "vitest";
import { BusinessClaimError, competingClaimApprovedReason, maxBusinessClaimPhotoBytes, maxPendingClaimsPerBusiness, normalizeCnpj } from "../businessClaim";
import { admin, fixture, jpeg, owner, png, rival, validCnpj } from "./businessClaimFixture";

test.each([
  ["11.222.333/0001-81", "11222333000181"],
  ["11222333000181", "11222333000181"],
  ["11.222.333/0001-80", null],
  ["11111111111111", null],
  ["1122233300018", null],
])("CNPJ %s is accepted only with valid check digits", (value, expected) => {
  expect(normalizeCnpj(value)).toBe(expected);
});

test("an owner's claim waits for review and repeating it keeps the same request", async () => {
  const f = fixture();
  expect(await f.submit()).toEqual({ status: "pending", submittedAt: 1_000, operationId: "submit" });
  expect(await f.submit()).toMatchObject({ operationId: "submit" });
  expect(await f.submit(owner, "another-form")).toEqual({ status: "pending", submittedAt: 1_000, operationId: "submit" });

  expect(f.ledger().claims).toHaveLength(1);
  expect(f.notices).toEqual([{ businessId: "business", businessTitle: "Café com Arte", audience: "administrators", claimId: "claim-1", outcome: "claim_opened" }]);
  expect(f.ledger().claims[0]).toMatchObject({ claimantId: "owner", claimantEmail: "owner@example.test", evidence: { kind: "cnpj", cnpj: "11222333000181" } });
  expect(f.business()).toEqual({ title: "Café com Arte", claimable: true, phones: ["22999990000"] });
  expect(await f.claims.readOwn({ businessId: "business", actor: owner })).toEqual({ claimable: true, contestable: false, owner: false, claim: { status: "pending", submittedAt: 1_000, operationId: "submit" } });
});

test("an invalid claim names each field to fix", async () => {
  const f = fixture();
  const error = await f.claims.submit({ businessId: "business", operationId: "submit", actor: owner, responsibleName: " ", cnpj: "123", note: "x".repeat(501) }).catch(caught => caught);

  expect(error).toBeInstanceOf(BusinessClaimError);
  expect(error).toMatchObject({ outcome: "validation" });
  expect(Object.keys(error.fieldErrors).sort()).toEqual(["cnpj", "note", "responsibleName"]);
});

test("a Business already owned or missing cannot be claimed", async () => {
  const f = fixture();
  f.setBusiness({ title: "Café com Arte", claimable: false, phones: [] });
  await expect(f.submit()).rejects.toMatchObject({ outcome: "not_claimable" });
  f.setBusiness(null);
  await expect(f.submit()).rejects.toMatchObject({ outcome: "not_claimable" });
});

test("approval transfers the Business, settles the competing claim and is audited", async () => {
  const f = fixture();
  await f.submit();
  await f.submit(rival);
  const [ownerClaim, rivalClaim] = f.ledger().claims;
  f.notices.length = 0;

  const result = await f.claims.review({ businessId: "business", claimId: ownerClaim!.id, expectedRevision: 2, operationId: "op-1", actor: admin, outcome: "approved", verification: "published_contact_call" });

  expect(result).toEqual({ revision: 3, status: "approved" });
  expect(f.business()?.claimable).toBe(false);
  expect(f.claimed).toEqual([{ businessId: "business", ownerId: "owner" }]);
  expect(f.notices).toEqual([
    { businessId: "business", businessTitle: "Café com Arte", claimantEmail: "owner@example.test", outcome: "approved" },
    { businessId: "business", businessTitle: "Café com Arte", claimantEmail: "rival@example.test", outcome: "rejected", reason: competingClaimApprovedReason },
  ]);
  expect(f.audits).toEqual([expect.objectContaining({ actorId: "admin", claimantId: "owner", outcome: "approved", verification: "published_contact_call", rejectedCompetingClaims: [rivalClaim!.id], operationId: "op-1" })]);
  expect(await f.claims.readOwn({ businessId: "business", actor: rival })).toEqual({ claimable: false, contestable: true, owner: false, claim: { status: "rejected", submittedAt: 1_000, operationId: "submit", reason: competingClaimApprovedReason } });
  expect(f.ledger().publishedPhones).toEqual(["22999990000"]);
});

test("a rejection tells the claimant why and lets them try again", async () => {
  const f = fixture();
  await f.submit();
  const claimId = f.ledger().claims[0]!.id;
  f.notices.length = 0;
  await f.claims.review({ businessId: "business", claimId, expectedRevision: 1, operationId: "op-1", actor: admin, outcome: "rejected", reason: "O CNPJ é de outra empresa." });

  expect(await f.claims.readOwn({ businessId: "business", actor: owner })).toMatchObject({ claim: { status: "rejected", reason: "O CNPJ é de outra empresa." } });
  expect(f.business()?.claimable).toBe(true);
  expect(f.claimed).toEqual([]);
  expect(f.notices).toEqual([{ businessId: "business", businessTitle: "Café com Arte", claimantEmail: "owner@example.test", outcome: "rejected", reason: "O CNPJ é de outra empresa." }]);
  await f.submit();
  expect(f.ledger().claims.map(claim => claim.status)).toEqual(["rejected", "pending"]);
});

test("a review needs an administrator, a confirmation method or reason, and the current revision", async () => {
  const f = fixture();
  await f.submit();
  const claimId = f.ledger().claims[0]!.id;
  const review = { businessId: "business", claimId, expectedRevision: 1, operationId: "op-1" };

  await expect(f.claims.review({ ...review, actor: owner, outcome: "approved", verification: "published_contact_call" })).rejects.toMatchObject({ outcome: "authorization" });
  await expect(f.claims.review({ ...review, actor: admin, outcome: "approved" })).rejects.toMatchObject({ outcome: "validation", fieldErrors: { verification: expect.any(String) } });
  await expect(f.claims.review({ ...review, actor: admin, outcome: "rejected", reason: "" })).rejects.toMatchObject({ outcome: "validation", fieldErrors: { reason: expect.any(String) } });
  await expect(f.claims.review({ ...review, expectedRevision: 0, actor: admin, outcome: "approved", verification: "cnpj_registry_match" })).rejects.toMatchObject({ outcome: "conflict" });
  await expect(f.claims.listPending({ actor: owner })).rejects.toMatchObject({ outcome: "authorization" });
  expect(f.business()?.claimable).toBe(true);
});

test("an approval is refused once the Business stopped being claimable", async () => {
  const f = fixture();
  await f.submit();
  f.setBusiness({ title: "Café com Arte", claimable: false, phones: [] });

  await expect(f.claims.review({ businessId: "business", claimId: f.ledger().claims[0]!.id, expectedRevision: 1, operationId: "op-1", actor: admin, outcome: "approved", verification: "cnpj_registry_match" }))
    .rejects.toMatchObject({ outcome: "not_claimable" });
});

test("a flooded Business stops accepting new claims until the dispute is reviewed", async () => {
  const f = fixture();
  for (let index = 0; index < maxPendingClaimsPerBusiness; index++) await f.submit({ ...owner, id: `claimant-${index}` });

  await expect(f.submit()).rejects.toMatchObject({ outcome: "limit" });
});

test("only an account with a confirmed e-mail can ask for a Business", async () => {
  const f = fixture();
  await expect(f.submit({ ...owner, emailVerified: false })).rejects.toMatchObject({ outcome: "unverified_email" });
  await expect(f.submit({ id: "owner", admin: false })).rejects.toMatchObject({ outcome: "unverified_email" });
  expect(f.ledger().claims).toEqual([]);
});

test("a claimant without a CNPJ sends photos that only an administrator can open", async () => {
  const f = fixture();
  expect(await f.submitPhotos([jpeg(), png()])).toEqual({ status: "pending", submittedAt: 1_000, operationId: "submit" });

  const claim = f.ledger().claims[0]!;
  expect(claim.evidence).toEqual({ kind: "photos", photos: [{ id: expect.any(String), mimeType: "image/jpeg" }, { id: expect.any(String), mimeType: "image/png" }] });
  expect(f.objects.size).toBe(2);
  const photoId = claim.evidence.kind === "photos" ? claim.evidence.photos[1]!.id : "";
  const read = { businessId: "business", claimId: claim.id, photoId };
  expect(await f.claims.readPhoto({ ...read, actor: admin })).toEqual({ bytes: png(), mimeType: "image/png" });
  await expect(f.claims.readPhoto({ ...read, actor: owner })).rejects.toMatchObject({ outcome: "authorization" });
  expect(await f.claims.readPhoto({ ...read, photoId: "other", actor: admin })).toBeNull();
});

test.each([
  ["no photo", []],
  ["more than three photos", [jpeg(), jpeg(), jpeg(), jpeg()]],
  ["a file that is not JPEG, PNG or WebP", [Uint8Array.from([0x47, 0x49, 0x46, 0x38])]],
  ["photos above the size limit", [jpeg(maxBusinessClaimPhotoBytes + 1)]],
])("a claim with %s asks for other photos and stores nothing", async (_case, photos) => {
  const f = fixture();
  await expect(f.submitPhotos(photos)).rejects.toMatchObject({ outcome: "validation", fieldErrors: { photos: expect.any(String) } });
  expect(f.objects.size).toBe(0);
});

test("a claim carries a CNPJ or photos, not both", async () => {
  const f = fixture();
  await expect(f.claims.submit({ businessId: "business", operationId: "submit", actor: owner, responsibleName: "Ana", cnpj: validCnpj, photos: [jpeg()] })).rejects.toMatchObject({ outcome: "validation" });
  expect(f.objects.size).toBe(0);
});

test("photos are not stored when the claim is not created", async () => {
  const f = fixture();
  await f.submitPhotos([jpeg()]);
  expect(await f.submitPhotos([jpeg()])).toMatchObject({ operationId: "submit" });
  expect(await f.submitPhotos([jpeg(), jpeg()], owner, "another-form")).toMatchObject({ operationId: "submit" });
  expect(f.objects.size).toBe(1);

  f.setBusiness({ title: "Café com Arte", claimable: false, phones: [] });
  await expect(f.submitPhotos([jpeg()], rival)).rejects.toMatchObject({ outcome: "not_claimable" });
  expect(f.objects.size).toBe(1);
});

test("without photo storage, photo claims are unavailable and CNPJ claims still work", async () => {
  const f = fixture({ photos: null });
  await expect(f.submitPhotos([jpeg()])).rejects.toMatchObject({ outcome: "unavailable" });
  expect(await f.submit()).toMatchObject({ status: "pending" });
});

test("the confirmation the reviewer names must fit the evidence, and photos never settle a dispute", async () => {
  const f = fixture();
  await f.submitPhotos([jpeg()]);
  await f.submit(rival);
  const [photoClaim, cnpjClaim] = f.ledger().claims;
  const review = { businessId: "business", expectedRevision: 2, operationId: "op-1", actor: admin, outcome: "approved" };
  const misfit = { outcome: "validation", fieldErrors: { verification: expect.any(String) } };

  await expect(f.claims.review({ ...review, claimId: photoClaim!.id, verification: "cnpj_registry_match" })).rejects.toMatchObject(misfit);
  await expect(f.claims.review({ ...review, claimId: cnpjClaim!.id, verification: "photo_evidence_match" })).rejects.toMatchObject(misfit);
  // Two pending claims are a dispute: photos cannot settle it.
  await expect(f.claims.review({ ...review, claimId: photoClaim!.id, verification: "photo_evidence_match" })).rejects.toMatchObject(misfit);
  await f.claims.review({ ...review, claimId: cnpjClaim!.id, outcome: "rejected", reason: "CNPJ de outra empresa." });
  expect(await f.claims.review({ ...review, expectedRevision: 3, claimId: photoClaim!.id, verification: "photo_evidence_match" })).toEqual({ revision: 4, status: "approved" });
  expect(f.audits.at(-1)).toMatchObject({ claimantId: "owner", verification: "photo_evidence_match" });
});

test("a reviewer cannot record a WhatsApp message as their own check", async () => {
  const f = fixture();
  await f.submit();

  await expect(f.claims.review({ businessId: "business", claimId: f.ledger().claims[0]!.id, expectedRevision: 1, operationId: "op", actor: admin, outcome: "approved", verification: "published_whatsapp_message" }))
    .rejects.toMatchObject({ outcome: "validation" });
});
