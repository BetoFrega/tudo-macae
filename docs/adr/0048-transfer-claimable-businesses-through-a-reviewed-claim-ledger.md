---
record: adr
id: "0048"
status: proposed
decided: 2026-11-06
---

# 48. Transfer a claimable Business through a reviewed claim ledger

## Context and requirements

Issue [#133](https://github.com/BetoFrega/tudo-macae/issues/133) lets the owner of a
claimable Business take over its page. On 2026-11-06 Beto chose manual review in `/admin`
as the proof rule (D-PdM-04). The reason: on 2026-11-04 the production D1 had 343 claimable
Businesses, all with a telephone number and none with an e-mail, and the Worker has no
WhatsApp or SMS provider. Ownership must keep following the Business identity
([0034](0034-ads-belong-to-advertiser-identities.md)). An owned profile must have a
`userId`, must not be `claimable` and must have no `source`
(`isOwnedAdvertiserProfile` in `packages/advertiser-identity/model.ts`).

## Decision

- Every claim and review for a Business lives in one ledger record:
  `kind: "operation"`, namespace `business_claims`, id = Business id. Several pending claims
  for one Business form a dispute, which the reviewer settles. The ledger is permanent.
  Each review also writes an `audit` record (namespace `business_claim_review`) with the
  administrative-audit retention.
- Approval is one `ClassifiedsPersistence.transact` with the review's operation id as
  idempotency key. That transaction re-reads the ledger and the profile, marks the claim
  approved, rejects every competing pending claim, and rewrites the profile. The profile
  gets `userId` = claimant and `identityType: "business"`, loses `claimable` and `source`,
  and its revision goes up by one. Public data such as name, contacts and Activity Areas
  stays unchanged. Its provenance is kept in the ledger and the audit.
- The claimant must be signed in with a verified e-mail. The Worker reads that e-mail from
  the account, never from the request, and stores it on the claim so the reviewer can
  compare it with public CNPJ records. To approve, the reviewer must name how they confirmed
  control: `published_contact_call` or `cnpj_registry_match`.
- The decision rules live in `createBusinessClaims`
  (`packages/advertiser-identity/businessClaim.ts`), behind a `BusinessClaimStore` seam.
  The D1 adapter in `apps/api-worker/lib/db/classifiedsBusinessClaims.ts` only maps records.
- After commit, the Worker emits `business_claimed` with the new owner as the actor and
  e-mails each affected claimant. Neither effect can undo the commit.

## Alternatives and consequences

- A new record kind `claim`. Rejected: the kind `CHECK` in `classifieds_records` would
  require rebuilding the main production table. The existing `operation` and `retirement`
  kinds already use namespaces for scoped collections.
- A separate D1 table. Rejected: the transfer could no longer commit in the same
  transaction as the profile without extending the persistence contract.
- Storing the pending claim in the profile body. Rejected: it allows only one claimant, and
  the private CNPJ and e-mail would sit beside data that public reads map.

Costs:

- The admin queue scans the `business_claims` namespace. The new `RecordQuery.namespace`
  filter is served by the primary key order. Reconsider once pending ledgers number in the
  thousands.
- The CNPJ is public, so it proves nothing on its own; the decision relies on the reviewer's
  confirmation step. The contest after transfer is the next section.

## Photos as evidence

A claimant without a CNPJ sends 1 to 3 photos of a document that shows their name and the
Business name instead (D-PdM-04, "CNPJ or photo"). A storefront, card or product photo does
not count; without the Business name on the document, the reviewer calls instead. The
ledger stores only each photo's id and type (`evidence.kind: "photos"`); the bytes live in a
private R2 bucket (`BUSINESS_CLAIM_PHOTOS`) that no public URL serves. Administrators open
them through `/admin/reivindicacoes/fotos/...`, and approving such a claim names
`photo_evidence_match` or a call. Rejected: the public Hosted Images pipeline, because any
of its URLs is readable by anyone, and D1, whose rows cap at 1 MB. The bucket expires
objects 180 days after upload, so storage needs no cleanup job. The
`business-claim-photo` flag releases photos separately from the claim.

## Contest after transfer

Beto approved on 2026-12-02 that anyone can contest a Business a claim transferred, with no
deadline, as a guard against a wrong or fraudulent approval. A contest is an ordinary claim
in the same ledger: it is accepted when the Business is owned by the account of its latest
approved claim (`owningClaim` in `packages/advertiser-identity/lib/businessClaimLedger.ts`).
A Business that an administrative ownership change moved has no such claim and cannot be
contested this way.

- The owner keeps the page unchanged while contests are pending, so opening one cannot lock
  out a legitimate owner. The owner's claim e-mail gets a notice when a contest opens and
  when it is settled (`kept` or `lost`).
- The first approval stores the Business's published phones in the ledger
  (`publishedPhones`). An owner can edit the page's phones, so a call to the current ones
  could reach whoever took it; approving a contest therefore accepts only
  `published_contact_call` to the stored phones. Businesses transferred before this field
  existed have none, and the reviewer finds the phone in a public source.
- Approving a contest moves the profile, with its Ads, to the contestant in the same
  transaction as an ordinary approval, and keeps the stored phones.
- `claims.contestable` and `claims.whatsapp.offered` are the only anonymous claim reads. The
  first tells the public page whether to show "Contestar" and reveals only that a claim
  transferred the Business; the second tells whether the site can receive a confirming message. The
  `business-claim-contest` flag releases new contests; pending ones stay reviewable.

## WhatsApp confirmation

Beto approved on 2026-12-24 that a message sent from the page's published WhatsApp transfers
a claimable Business without a reviewer, and that every detectable conflict goes to manual
review instead. This is the only transfer in the ledger that no administrator decides.

- The person sends us the message; the claim never messages them. The site shows a text that names
  the masked account e-mail, the page and a one-hour code, and the message must arrive
  unchanged. The text is the consent: someone tricked into sending a stranger's message can
  read which account it favors. A person who sends it anyway loses the page until a contest,
  the remaining risk of this path.
- The webhook in `apps/api-worker/lib/whatsappWebhook.ts` accepts a message only when Meta's
  signature over the raw body and our `phone_number_id` both match. The text and sender of a
  message with a claim code are neither stored nor logged; the
  [support inbox](../agents/support-inbox.md) keeps only the other messages.
- `createWhatsappBusinessClaims` compares Brazilian numbers with or without the ninth digit.
  A sender without country code 55, or that Meta reports only by its own id, proves nothing.
- A number on another page, a contact changed during the request, or another account's pending
  claim suspends the request. The person sends an ordinary claim, and the earlier one stays.
- The transfer is an approved claim with `evidence.kind: "whatsapp"`, verification
  `published_whatsapp_message` and the actor `whatsapp-confirmation`, so contests work as for
  any other. The request is a separate `operation` record that the transfer deletes in the
  same transaction, which makes a redelivered message a no-op.
- A request that confirms nothing is deleted within 30 days of its start, as the Privacy Policy
  promises: the hourly maintenance takes it from the 29th day, whatever the flag says.
- Code from before this section cannot parse `whatsapp` evidence. To undo the feature, turn
  the `business-claim-whatsapp` flag off; revert the code only while no such claim exists.

Rejected: sending a code to the published number, because outbound templates cost money and
message a business that asked for nothing; and trusting a click on the WhatsApp link, which
proves nothing about the sender.

Configuration and activation follow the
[WhatsApp claim runbook](../agents/business-claim-whatsapp.md).
