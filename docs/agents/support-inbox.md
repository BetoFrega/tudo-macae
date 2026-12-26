---
trigger: when_configuring_activating_or_changing_the_whatsapp_support_inbox
---

# WhatsApp support inbox runbook

Administrators read and answer in `/admin/mensagens` what people send to our WhatsApp number.
Messages reach the same webhook as the claims in the
[WhatsApp claim runbook](business-claim-whatsapp.md), whose settings and Meta registration come
first.

## Authorization

Adding a payment method at Meta and turning on the `whatsapp-support-inbox` Flagship flag each
need Beto's explicit authorization. The Privacy Policy (section 6) promises deletion within 90
days of the last message, says that only administrators read a conversation and that a message
confirming a claim is never kept; storing anything else needs a new revision first.

## Activation

1. Confirm that Privacy Policy revision 1.3.0 or later is live.
2. A person stores a Meta system-user token that can send messages with
   `wrangler secret put WHATSAPP_ACCESS_TOKEN` on the API Worker; no agent reads it. Without it
   the inbox stores nothing and the panel hides it, even with the flag on.
3. After authorization, turn the flag on. The web and API Workers read the same flag.
4. Write to our number from another phone, answer in `/admin/mensagens`, and wait for
   "Entregue".

Messages delivered while the flag is off are acknowledged and dropped; turning it on replays
nothing.

## Limits from Meta

- A free-form reply is accepted only within 24 hours of the person's last message.
- Since 2026-10-01, a number has 1,000 free replies a month. Without a payment method Meta stops
  delivering past them and charges nothing
  ([pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing),
  consulted 2026-12-25).

## Check

| Event | Meaning |
| --- | --- |
| `support_inbox_delivery` | Counts of messages and reply reports received, repeated ones included. With `reason: unrecognized_payload`, Meta's format differs from the one the webhook reads |
| `support_inbox_reply_failed` | `stage: send` is Meta's answer to our request, `stage: delivery` a later report, logged again when Meta repeats it. `code` is [Meta's error code](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes) |
| `support_inbox_notice_failed` | Administrators got no e-mail; the conversation still waits in the panel |

A webhook failure logs `business_claim_whatsapp_delivery` with `failed`, whichever part failed,
and Meta delivers again. `authentication.expiry` counts deleted conversations as
`support_conversation`.

## Disable

Turn the flag off. New messages are dropped, and the panel hides the conversations; the hourly
maintenance still deletes them on time.
