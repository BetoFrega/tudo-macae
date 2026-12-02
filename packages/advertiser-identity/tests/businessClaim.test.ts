import { expect, test } from "vitest";
import {
  BusinessClaimError, competingClaimApprovedReason, createBusinessClaims, maxBusinessClaimPhotoBytes, maxPendingClaimsPerBusiness, normalizeCnpj,
  type BusinessClaimActor, type BusinessClaimAudit, type BusinessClaimLedger, type BusinessClaimPhotoStore, type ClaimedBusiness,
} from "../businessClaim";

const validCnpj = "11.222.333/0001-81";
const owner = { id: "owner", admin: false, email: "owner@example.test", emailVerified: true };
const rival = { id: "rival", admin: false, email: "rival@example.test", emailVerified: true };
const admin = { id: "admin", admin: true };

const jpeg = (size = 16) => Uint8Array.from({ length: size }, (_, index) => [0xFF, 0xD8, 0xFF][index] ?? 0);
const png = () => Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0]);

function photoBucket() {
  const objects = new Map<string, { bytes: Uint8Array; mimeType: string }>();
  const store: BusinessClaimPhotoStore = {
    put: async (key, bytes, mimeType) => {
      objects.set(key, { bytes, mimeType });
    },
    get: async key => objects.get(key) ?? null,
    delete: async (key) => {
      objects.delete(key);
    },
  };
  return { store, objects };
}

function fixture(options: { photos?: BusinessClaimPhotoStore | null } = {}) {
  const bucket = photoBucket();
  let ledger: BusinessClaimLedger = { revision: 0, claims: [] };
  let business: ClaimedBusiness | null = { title: "Café com Arte", claimable: true };
  const audits: BusinessClaimAudit[] = [];
  const claimed: unknown[] = [];
  const notices: unknown[] = [];
  let sequence = 0;
  const claims = createBusinessClaims({
    store: {
      read: async () => ({ ledger, business }),
      transact: async (_id, change) => {
        const result = change(ledger, business);
        ledger = result.ledger;
        if (result.transfer) business = { ...business!, claimable: false };
        if (result.audit) audits.push(result.audit);
        return ledger;
      },
      listPending: async () => [{ businessId: "business", title: business!.title, revision: ledger.revision, claims: ledger.claims.filter(claim => claim.status === "pending") }],
    },
    ...(options.photos === null ? {} : { photos: options.photos ?? bucket.store }),
    now: () => 1_000,
    newId: () => `claim-${++sequence}`,
    claimed: event => claimed.push(event),
    notify: async (sent) => {
      notices.push(...sent);
    },
  });
  const submit = (actor: BusinessClaimActor = owner) => claims.submit({ businessId: "business", actor, responsibleName: "Ana", cnpj: validCnpj });
  const submitPhotos = (photos: unknown, actor: BusinessClaimActor = owner) => claims.submit({ businessId: "business", actor, responsibleName: "Ana", photos });
  return { claims, audits, claimed, notices, submit, submitPhotos, objects: bucket.objects, ledger: () => ledger, business: () => business, setBusiness: (value: ClaimedBusiness | null) => {
    business = value;
  } };
}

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
  expect(await f.submit()).toEqual({ status: "pending", submittedAt: 1_000 });
  await f.submit();

  expect(f.ledger().claims).toHaveLength(1);
  expect(f.ledger().claims[0]).toMatchObject({ claimantId: "owner", claimantEmail: "owner@example.test", evidence: { kind: "cnpj", cnpj: "11222333000181" } });
  expect(f.business()).toEqual({ title: "Café com Arte", claimable: true });
  expect(await f.claims.readOwn({ businessId: "business", actor: owner })).toEqual({ claimable: true, claim: { status: "pending", submittedAt: 1_000 } });
});

test("an invalid claim names each field to fix", async () => {
  const f = fixture();
  const error = await f.claims.submit({ businessId: "business", actor: owner, responsibleName: " ", cnpj: "123", note: "x".repeat(501) }).catch(caught => caught);

  expect(error).toBeInstanceOf(BusinessClaimError);
  expect(error).toMatchObject({ outcome: "validation" });
  expect(Object.keys(error.fieldErrors).sort()).toEqual(["cnpj", "note", "responsibleName"]);
});

test("a Business already owned or missing cannot be claimed", async () => {
  const f = fixture();
  f.setBusiness({ title: "Café com Arte", claimable: false });
  await expect(f.submit()).rejects.toMatchObject({ outcome: "not_claimable" });
  f.setBusiness(null);
  await expect(f.submit()).rejects.toMatchObject({ outcome: "not_claimable" });
});

test("approval transfers the Business, settles the competing claim and is audited", async () => {
  const f = fixture();
  await f.submit();
  await f.submit(rival);
  const [ownerClaim, rivalClaim] = f.ledger().claims;

  const result = await f.claims.review({ businessId: "business", claimId: ownerClaim!.id, expectedRevision: 2, operationId: "op-1", actor: admin, outcome: "approved", verification: "published_contact_call" });

  expect(result).toEqual({ revision: 3, status: "approved" });
  expect(f.business()?.claimable).toBe(false);
  expect(f.claimed).toEqual([{ businessId: "business", ownerId: "owner" }]);
  expect(f.notices).toEqual([
    { businessId: "business", businessTitle: "Café com Arte", claimantEmail: "owner@example.test", outcome: "approved" },
    { businessId: "business", businessTitle: "Café com Arte", claimantEmail: "rival@example.test", outcome: "rejected", reason: competingClaimApprovedReason },
  ]);
  expect(f.audits).toEqual([expect.objectContaining({ actorId: "admin", claimantId: "owner", outcome: "approved", verification: "published_contact_call", rejectedCompetingClaims: [rivalClaim!.id], operationId: "op-1" })]);
  expect(await f.claims.readOwn({ businessId: "business", actor: rival })).toEqual({ claimable: false, claim: { status: "rejected", submittedAt: 1_000, reason: competingClaimApprovedReason } });
});

test("a rejection tells the claimant why and lets them try again", async () => {
  const f = fixture();
  await f.submit();
  const claimId = f.ledger().claims[0]!.id;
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
  f.setBusiness({ title: "Café com Arte", claimable: false });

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
  expect(await f.submitPhotos([jpeg(), png()])).toEqual({ status: "pending", submittedAt: 1_000 });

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
  await expect(f.claims.submit({ businessId: "business", actor: owner, responsibleName: "Ana", cnpj: validCnpj, photos: [jpeg()] })).rejects.toMatchObject({ outcome: "validation" });
  expect(f.objects.size).toBe(0);
});

test("photos are not stored when the claim is not created", async () => {
  const f = fixture();
  await f.submitPhotos([jpeg()]);
  await f.submitPhotos([jpeg(), jpeg()]);
  expect(f.objects.size).toBe(1);

  f.setBusiness({ title: "Café com Arte", claimable: false });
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
