import { expect, test } from "vitest";
import { admin, fixture, owner, rival } from "./businessClaimFixture";

/** A Business a claim transferred to `owner`, whose page later published another phone. */
async function transferred(options: { contestsReleased?: boolean } = { contestsReleased: true }) {
  const f = fixture(options);
  await f.submit();
  await f.claims.review({ businessId: "business", claimId: f.ledger().claims[0]!.id, expectedRevision: 1, operationId: "op-1", actor: admin, outcome: "approved", verification: "cnpj_registry_match" });
  f.setBusiness({ ...f.business()!, phones: ["22988887777"] });
  f.notices.length = 0;
  return f;
}

test("another account can contest a Business a claim transferred, and the owner and administrators hear of it", async () => {
  const f = await transferred();
  expect(await f.claims.readContestable({ businessId: "business" })).toEqual({ contestable: true });

  expect(await f.submit(rival)).toEqual({ status: "pending", submittedAt: 1_000, operationId: "submit" });
  expect(f.notices).toEqual([
    { businessId: "business", businessTitle: "Café com Arte", ownerEmail: "owner@example.test", outcome: "contested" },
    { businessId: "business", businessTitle: "Café com Arte", audience: "administrators", claimId: "claim-2", outcome: "contest_opened" },
  ]);
  expect(f.business()).toMatchObject({ ownerId: "owner", phones: ["22988887777"] });
  await expect(f.submit(owner)).rejects.toMatchObject({ outcome: "owner" });
  expect(await f.claims.readOwn({ businessId: "business", actor: owner })).toMatchObject({ contestable: false, owner: true });
});

test("contests stay closed until released, and a Business no claim transferred cannot be contested", async () => {
  const closed = await transferred({ contestsReleased: false });
  await expect(closed.submit(rival)).rejects.toMatchObject({ outcome: "not_claimable" });
  await expect((await transferred({})).submit(rival)).rejects.toMatchObject({ outcome: "not_claimable" });

  const f = fixture({ contestsReleased: true });
  f.setBusiness({ title: "Café com Arte", claimable: false, ownerId: "owner", phones: ["22999990000"] });
  await expect(f.submit(rival)).rejects.toMatchObject({ outcome: "not_claimable" });
  expect(await f.claims.readContestable({ businessId: "business" })).toEqual({ contestable: false });
});

test("the reviewer sees the owner and the phones published before the transfer, and only a call to them moves the page", async () => {
  const f = await transferred();
  await f.submit(rival);
  f.notices.length = 0;
  const contest = f.ledger().claims.at(-1)!;
  const [pending] = await f.claims.listPending({ actor: admin });
  expect(pending).toMatchObject({ claims: [{ id: contest.id }], contest: { ownerEmail: "owner@example.test", publishedPhones: ["22999990000"] } });

  const review = { businessId: "business", claimId: contest.id, expectedRevision: 3, operationId: "op-2", actor: admin, outcome: "approved" };
  await expect(f.claims.review({ ...review, verification: "cnpj_registry_match" })).rejects.toMatchObject({ outcome: "validation", fieldErrors: { verification: expect.stringContaining("dono atual") } });
  expect(await f.claims.review({ ...review, verification: "published_contact_call" })).toEqual({ revision: 4, status: "approved" });

  expect(f.business()).toMatchObject({ ownerId: "rival", claimable: false });
  expect(f.claimed.at(-1)).toEqual({ businessId: "business", ownerId: "rival" });
  expect(f.notices).toEqual([
    { businessId: "business", businessTitle: "Café com Arte", claimantEmail: "rival@example.test", outcome: "approved" },
    { businessId: "business", businessTitle: "Café com Arte", ownerEmail: "owner@example.test", outcome: "lost" },
  ]);
  // The phones a later contest calls stay the ones the catalog published, not ones an owner set.
  expect(f.ledger().publishedPhones).toEqual(["22999990000"]);
  expect(await f.claims.readOwn({ businessId: "business", actor: owner })).toMatchObject({ contestable: true, owner: false });
});

test("a rejected contest keeps the page with its owner, who is told", async () => {
  const f = await transferred();
  await f.submit(rival);
  f.notices.length = 0;
  await f.claims.review({ businessId: "business", claimId: f.ledger().claims.at(-1)!.id, expectedRevision: 3, operationId: "op-2", actor: admin, outcome: "rejected", reason: "O telefone do negócio não confirmou." });

  expect(f.business()).toMatchObject({ ownerId: "owner" });
  expect(f.notices).toEqual([
    { businessId: "business", businessTitle: "Café com Arte", claimantEmail: "rival@example.test", outcome: "rejected", reason: "O telefone do negócio não confirmou." },
    { businessId: "business", businessTitle: "Café com Arte", ownerEmail: "owner@example.test", outcome: "kept" },
  ]);
});
