# Production journey test data

Read before creating test accounts, Businesses or mail in production, or before
running a journey there.

## Rule

A journey runs every step it tests through the interface, from where a real person
starts: signed out, on a phone, from the invitation e-mail or a search. Seeded state
stands only for steps outside the journey under test. Starting the claim journey from a
pre-confirmed account hid the broken return from e-mail confirmation (#297).

## Test accounts and mail

- Accounts use `jornada+<run>@tests.tudomacae.com.br`. Email Routing delivers that
  domain to the `tudo-macae-test-mailbox-production` Worker (`apps/test-mailbox`), which
  keeps each message in the R2 bucket `tudo-macae-test-mail` for three days.
- Read a run's mail with
  `curl -H "authorization: Bearer $SYNTHETIC_JOURNEY_TOKEN" "https://tudo-macae-test-mailbox-production.frega.workers.dev/mensagens?para=<address>"`;
  the answer lists the newest messages, raw, newest first.
- Sign-up and sign-in skip Turnstile only for those accounts and only with
  `SYNTHETIC_JOURNEY_TOKEN` in `x-turnstile-token`; each use logs
  `authentication.synthetic_journey.admitted`. A browser journey supplies the token by
  serving a stub for `challenges.cloudflare.com/turnstile/v0/api.js` whose `render`
  calls `callback(token)`.

## Seeded Businesses and expiry

- `POST https://tudo-macae-api-production.frega.workers.dev/api/jornada/negocios` with
  `authorization: Bearer $SYNTHETIC_JOURNEY_TOKEN` creates one claimable Business from
  a fixed template (`Teste Jornada <UTC minute> (não é um negócio real)`, Serviços ›
  Consultoria empresarial, an unassigned 22-00 number) and answers
  `{ id, title, path, expiresAt }`. No field comes from the caller.
- Every Perfil, Negócio and Anúncio a test-domain account or the seed endpoint writes
  is stored with `testFixture: true` (`apps/api-worker/lib/db/testFixtures.ts`). Such a
  record stays readable by its id, so the claim page works, but its page is `noindex`
  and the Business catalog, the site search, the sitemaps and the supply snapshot leave
  it out.
- `POST https://tudo-macae-api-production.frega.workers.dev/api/jornada/limpeza` with
  the same bearer and `{ "businessId": "<seeded id>", "email": "<run address>" }`
  deletes that seeded Business with its claim ledger, and that test-domain account with
  its Perfis, Anúncios and unpublished Anúncios. It answers `{ business, account }`, each `deleted` or
  `absent`; an id the seed endpoint did not register, or an address outside the test
  domain, is `absent` and nothing is deleted. The journey calls it in `afterAll`, which
  runs after a failed step too (log event `synthetic_journey.cleanup`).
- As a backstop, the hourly maintenance deletes, 24 hours after creation, each seeded
  Business still registered, and each `@tests.tudomacae.com.br` account with its Perfis
  and Anúncios (`apps/api-worker/lib/syntheticJourney.ts`, log event
  `synthetic_journey.expiry`).
- Test-domain accounts count as internal in the supply snapshot, and their claims do
  not e-mail the administrators.

## Daily journey

`.github/workflows/production-journey.yml` runs `tests/e2e/production-journey/` every day
at 07:17 BRT on an iPhone 13 viewport in Chromium: a visitor searches and reaches a
Business's contact; an owner opens a seeded Business's claim page, creates the account
there, confirms it through the mailed link and sends the claim; the same account
publishes an Anúncio; a newcomer opens the seeded Business's referral invite, creates a
Business through the page preview, creating a second account (`jornada+<run>-convite@`)
on the way, taps the suggested type with nothing sent before publishing, sees the 10
welcome points and downloads the story art. The seeded Business refers instead of a real one,
whose public page would list the test Business as a partner. When the run ends, passed or
failed, it deletes the seeded Business and both accounts through the cleanup endpoint.
Headless Chromium has no native share sheet, so the art arrives as a download; only a
real phone proves the share. A failure opens or comments on the `production-journey` issue;
the run keeps the screenshots for 14 days. Run the visitor part locally with any
token value: `SYNTHETIC_JOURNEY_TOKEN=x pnpm --filter @tudomacae/e2e exec playwright test --config production-journey/playwright.config.ts -g visitante`.

## Public repository

The repository, its Actions logs and its artifacts are public, so the token is the only
barrier. A journey serves the Turnstile stub only to `www.tudomacae.com.br` pages,
follows only links to that host, and keeps screenshots only: no Playwright trace, video
or HAR, which would record the token header.

## Setup, once

1. Email Routing: enable the `tests.tudomacae.com.br` subdomain, enable subaddressing,
   and route `jornada@tests.tudomacae.com.br` to the mailbox Worker (catch-all rules
   cover apex domains only).
2. R2: create `tudo-macae-test-mail` with a lifecycle rule deleting objects after 3 days.
3. Store a random `SYNTHETIC_JOURNEY_TOKEN` in the repository's `production`
   environment secrets, then run the `Test mailbox` workflow.

## Rotate or stop

Replace the repository secret and rerun `Test mailbox` to rotate. To stop every bypass
at once, delete the secret from the API Worker:
`wrangler secret delete SYNTHETIC_JOURNEY_TOKEN --name tudo-macae-api-production`.
