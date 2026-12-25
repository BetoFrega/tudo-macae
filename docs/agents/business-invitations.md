---
trigger: when_changing_the_invitation_unsubscribe_or_its_records
---

# Business invitations

No code sends Business invitations. The invitations and reminders already delivered
by e-mail link to `/convites/descadastrar/<token>`, so that link and the records it
reads must keep working.

The page changes nothing until the recipient presses its button, because mail scanners
open links. The button calls `invitations.unsubscribe`, which needs no session:
`apps/api-worker/lib/db/classifiedsBusinessInvitations.ts` resolves the address and
suppresses it.

## Records

All live in production D1 (`tudo-macae-classifieds-production`), table
`classifieds_records`, kind `operation`. Do not delete them.

| Namespace | Id | Holds |
| --- | --- | --- |
| `business_invitations` | Business id | The invited address and what was sent to it, with `reminder` for the single reminder. |
| `business_invitation_tokens` | Unsubscribe token | The Business id whose invitation carried it. |
| `email_suppressions` | SHA-256 of the lowercase address | An unsubscribe. |

Any new unsolicited e-mail to a Business owner must skip the addresses in
`email_suppressions`.

Addresses are personal data: they never enter the repository, a ticket or a log.
