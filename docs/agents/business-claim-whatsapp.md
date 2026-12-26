---
trigger: when_configuring_activating_or_disabling_business_claims_by_whatsapp
---

# WhatsApp claim runbook

Rules and rationale: [ADR 0048](../adr/0048-transfer-claimable-businesses-through-a-reviewed-claim-ledger.md#whatsapp-confirmation).

The path needs both the settings and the `business-claim-whatsapp` Flagship flag. Without all
four settings the webhook answers 404 and the claim page keeps only the reviewed request.

## Authorization

A rehearsal with the real number, any spending or number change, and turning the flag on each
need Beto's explicit authorization. The Privacy Policy describes these messages and the 30-day
limit of unconfirmed requests; a change to what is received or kept needs a new revision first.

## Settings

| Name | Where | Value |
| --- | --- | --- |
| `WHATSAPP_PHONE_NUMBER_ID` | GitHub repository variable | Meta's id of our number |
| `WHATSAPP_RECEIVER_NUMBER` | GitHub repository variable | Our number, digits only, with 55 |
| `WHATSAPP_APP_SECRET` | API Worker secret | The Meta app's secret |
| `WHATSAPP_VERIFY_TOKEN` | API Worker secret | A random value, repeated in Meta's webhook form |

A person sets the two secrets with `wrangler secret put`; no agent reads them. The variables
reach the Worker on the next deploy.

In the Meta app, register `https://<API Worker public host>/api/whatsapp/webhook` and
subscribe only to `messages`. Meta verifies the address when it is registered, so deploy the
settings first. Messages without a request code belong to the
[support inbox](support-inbox.md), which has its own flag and token.

## Check

`GET` on the webhook without a token answers 403 when configured and 404 when not. Each
message that carries a request code logs `business_claim_whatsapp_message` with its outcome.
While the flag is off, any accepted delivery with a text message logs that event with outcome
`release_off` and changes nothing, so the settings can be proved before activation.
A delivery that could not be judged logs `business_claim_whatsapp_delivery` with a `reason`:

| Reason | Meaning |
| --- | --- |
| `invalid_signature` | `WHATSAPP_APP_SECRET` is wrong, or the sender is not Meta |
| `unrecognized_payload` | Meta's format differs from the one the webhook reads |
| `other_receiver` | `WHATSAPP_PHONE_NUMBER_ID` is wrong, or the message went to another number of the account |
| `failed` | Our failure, with `causeCode`; `feature_flag_evaluation` means Flagship gave no answer. The webhook answers 503 and Meta delivers again |

Meta does not repeat the two middle cases, because the webhook answers 200.

The hourly maintenance deletes requests that confirmed nothing. If one run cannot finish, it logs
`classifieds.business_claim_whatsapp.purge_pending` with `oldestPendingHours`; the Privacy
Policy's limit is 720 hours.

PostHog receives `business_claim_whatsapp_started`, `business_claimed` with
`claim_method: "whatsapp"`, `business_claim_whatsapp_suspended` and
`business_claim_review_requested`, the last two with `reason`.

## Disable

Turn the flag off. Pending requests stop confirming at once, their messages are dropped, open
pages switch to the reviewed request at their next check, and
finished transfers and contests keep working. Do not revert the code after the first WhatsApp
transfer: earlier code cannot read its evidence.
