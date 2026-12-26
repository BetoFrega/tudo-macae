# Site search operation

The visitor searches from the header or `/busca?q=`; `packages/site-search`
owns the public contract (outcomes, deduplication, presentation) and hides the
provider. One list by relevance covers the public pages of Classificados and
Editorial; `tipo` narrows it:

| Result type | Glossary term | Label | Public route | `tipo` |
| --- | --- | --- | --- | --- |
| `business` | Negócio (Classifieds) | Negócio | `/negocio/<id>/<slug>` | `negocios` |
| `ad` | Anúncio (Classifieds) | Anúncio | `/anuncio/<id>/<slug>` (not `/editar`) | `anuncios` |
| `category` | Categoria (Classifieds) | Categoria | `/categoria/<id>/<slug>` | `navegacao` |
| `subcategory` | Subcategoria (Classifieds) | Subcategoria | `/categoria/<id>/<slug>/<id>/<slug>` | `navegacao` |
| `article` | Matéria (Editorial) | Notícia | `/noticia/<id>/<slug>` | `noticias` |
| `editorial-section` | Editoria (Editorial) | Editoria | `/editoria/<id>/<slug>` | `navegacao` |
| `topic` | Assunto (Editorial) | Assunto | `/assunto/<id>/<slug>` | `navegacao` |
| `page` | none: entry and institutional pages | Página | `/`, `/negocios`, `/noticias`, terms, privacy | `navegacao` |

Category and Subcategory titles are shown as the Classifieds path, such as
"Restaurantes › Padarias".

The product decision for the editorial filter name lives in
[Encontrar matérias](https://app.notion.com/p/3f684301eab3810e9a9bed3d968d32cb?pvs=204).
The table above maps result types and labels; it does not supersede the accepted
filter decision or certify that its presentation has been deployed.

Only documents built from public pages enter the index
(`packages/site-search/lib/searchDocuments.ts`), each with its result type. A filtered
search asks the index for those types; when that answer has no presentable page, the app
repeats the search unfiltered and filters itself. There is no ranking beyond the index's
own, and a result may briefly point to a page withdrawn after the last index write.

## Release flag

None. The PostHog flag `site-search` was removed after full adoption on 2026-10-24.
The Flagship flag `site-search-own-index`, which chose between AI Search and the own
index, was retired in code with AI Search (#340); the Worker no longer reads it.

## Runtime configuration

| Variable | Where | Value |
| --- | --- | --- |
| `SITE_SEARCH_URL` | Web Worker runtime (`web-worker/productionVariables.ts`) | HTTPS origin of the search Worker, no path |

HTTPS is required; an `http` loopback origin is accepted for a local provider. Without `SITE_SEARCH_URL` every search reports
`unavailable`.

## Worker and index

`apps/site-search` receives `POST /search` `{ "query": "…", "types"?: [...] }` only
through its `WebRenderer` service binding (`apps/site-search/entry.ts`); its public HTTP
handler answers every request with 401, as [the public article index](public-article-index.md)
does. It queries the own index below and answers `{ chunks, durationMs }`, `429` when
Workers AI reports an exhausted allowance, or `502` for any other index failure,
including missing bindings. There is no fallback provider. The app applies one
15-second deadline to the search and its unfiltered retry (`timeout`) and maps
`503`/network failures to `unavailable`.

`web-worker/productionVariables.ts` points `SITE_SEARCH_URL` at
`https://tudo-macae-site-search.frega.workers.dev` and binds `SITE_SEARCH`, which
carries calls to that origin (`web-worker/outboundBindings.ts`). Normal Worker
publication follows [Production delivery](production-delivery.md).

Each chunk carries the page URL as `key` and its description as YAML front matter;
presentation uses that `description` as the snippet.

### Own index

The Worker holds the site's own index:
D1 `tudo-macae-site-search` (`search_documents` plus FTS5 table
`search_documents_fts`) and Vectorize index `tudo-macae-site-search` (1024 dims,
cosine, metadata index on `type`). The `SearchIndexWriter` entrypoint
(`apps/site-search/writer.ts`) embeds only new or changed documents with
`@cf/qwen/qwen3-embedding-0.6b`; `retain` refuses an empty set.

A document holds the page's whole public content: a Business's name, description,
activity areas and visible offerings; an Ad's title, full text, category and photo
captions (`packages/site-search/lib/searchDocuments.ts`).

The index follows writes, not a schedule (`apps/api-worker/lib/siteSearchChanges.ts`):

- After each committed Classifieds write, the API Worker sends `{kind, id}` for every
  Business or Ad the write may have changed to the `SEARCH_CHANGES` queue, with the
  request's `x-request-id` as `correlationId`. Hiding, trashing or
  restoring a Business names it and each of its Ads. A taxonomy write or an identity
  deletion sends `{kind: "all"}`. A failed send is logged as `site_search_change_publish` and
  never fails the write.
- The API Worker also consumes that queue. It reads each entity's current public
  state anonymously, so only public data enters, then upserts it or removes it from
  the index through the `SEARCH_INDEX` binding. A change whose entity cannot be read,
  including an unreadable offering flag, retries alone; a failed index write retries
  the batch. After 5 retries a message lands in the dead-letter queue. Each batch logs
  `site_search_change` with counts, attempts and the writers' correlation ids only.
- `{kind: "all"}` rebuilds: it indexes the pages without an entity, queues every
  public Business and Ad, and `retain`s only those pages. Changing the offering-catalog
  flag emits no change, so rebuild after it, and after each deployment that changes
  what a document holds: send that body to the queue (Cloudflare queue messages API).

`deploy.mjs` binds the writer and the queue only when `SITE_SEARCH_SERVICE` is set
(production), naming the queues `<service>-changes` and `<service>-changes-dlq`.
Wrangler refuses a queue that does not exist, so create both before the first
deployment that names them.

A query (`apps/site-search/hybridSearch.ts`) fuses Vectorize top 50 and FTS5 bm25
top 50 by reciprocal rank. Score ranking changes with the reference queries in
`apps/site-search/relevance`.

When a search in the home mural finds nothing, the app asks `POST /business-type` which
type of business solves the need, offering only the types with a Business in the mural.
The Worker (`apps/site-search/businessTypes.ts`) puts the question to the decision model
`@cf/cloudflare/clef-flash` and returns the type with more than half of the probability,
or none. Any failure, including the 404 of a Worker that lacks the route, leaves the
mural with its popular types. When the question, the model or the taxonomy changes, run
`apps/site-search/relevance/scoreBusinessTypes.ts`, whose header says how, against the
needs in `businessTypes.json`; an unrelated type fails it.

Migrations in `apps/site-search/migrations` are applied by the operator
(`pnpm --filter site-search-worker run migrate`); delivery refuses to start while
one is pending.

## Telemetry

- Server: one `site_search` log per answered search or choice of business type
  (`filter: "business-type"`) with `outcome`, `filter`, `resultCount`,
  `durationMs` (app → Worker round trip), `providerDurationMs` (Worker index query),
  `service`, `environment`, `release` and `correlationId` (the Cloudflare ray). Failures are
  `ERROR` (`WARNING` for `quota`); `empty` is `INFO`.
- Server: `site_search_claim_invitation` (`ERROR`, `outcome: "omitted"`) when the
  Businesses of the results cannot be read for the owner invitation.
- Worker: `site_search_worker` with outcome, status class, chunk count, latency,
  `errorName` on `provider-error`, release and propagated `correlationId`; invocation
  logs stay disabled.
- Browser (PostHog): `site_search_submitted` (`source_surface`),
  `site_search_completed` (`outcome`, `result_count`, `type_filter`) and
  `site_search_result_clicked` (`position`, `result_type`, `type_filter`).
- Never recorded by the application: query, snippets, titles, result URLs or their
  hashes. `q` is removed from `/busca` URLs in events and in replay page/network
  URLs; the forms and results carry `ph-no-capture`, and the page title is fixed.
- The shareable URL carries `q`, which platform request logs see before any
  application code runs:
  - `apps/www-origin/wrangler.jsonc` disables invocation logs;
  - the `_Default` sink of `macaetem-dev` excludes Cloud Run request logs of
    `/busca` (exclusion `site-search-query-urls`, applied 2026-09-27; remove with
    `gcloud logging sinks update _Default --project=macaetem-dev --remove-exclusions=site-search-query-urls`);
    the `site_search` log keeps outcomes and latency;
  - `/busca` and `/negocios` set `referrer: origin`, so result clicks send no query
    onward;
  - the same sink also excludes Cloud Run request logs of `/negocios?` (exclusion
    `negocios-query-urls`, applied 2026-10-10 by the product owner and confirmed by
    them 2026-10-14; remove with
    `gcloud logging sinks update _Default --project=macaetem-dev --remove-exclusions=negocios-query-urls`).

Alerts and dashboards (outcome rates, latency percentiles, quota refusals, index
job health) still need their query, window, minimum volume and threshold (#1378).
The product owner activated the public audience on 2026-09-28 before they exist;
until then, detect sustained `timeout`, `unavailable`, `provider-error` or `quota`
outcomes by reading `site_search` and `site_search_worker` logs.

## Local and E2E verification

Unit tests cover the contract and adapters through the package entry points;
`pnpm run test:worker apps/site-search` covers the Worker. The E2E stack serves
`tests/e2e/bin/siteSearchFake.ts` as a loopback Worker, and specs script replies
per query. CI never depends on the external ranking.

## Release gate

All these checks passed before public activation on 2026-09-28; the evidence is
in #1377. Repeat them after replacing the provider, the index or the Worker transport.

- The `www-origin` deploy reads back with invocation logs disabled.
- Workers AI, Vectorize and D1 consumption stays within the approved spending
  review; the account is on Workers Paid.
- A `{kind: "all"}` rebuild completes without dead-lettered messages and every result
  type is indexed.
- A search from the web Worker through its `SITE_SEARCH` binding reaches the own index, and
  `site_search_worker` carries the caller's `x-request-id` as `correlationId`.
- Representative queries against the real index: known names and titles appear among
  the first results, intents ("conserto de celular", "obras no trânsito") return
  pertinent pages, and each `tipo` filter returns its type.
- Automated responsive, keyboard and accessible-name checks of the header entry,
  form, results, empty and failure states, per the journey matrix in
  `ACCESSIBILITY.md`.
- Queryable export of `site_search`/`site_search_worker` logs and PostHog events,
  sanitization and correlation, plus replay masking read back from PostHog.

Alerts and the dashboard were not part of this gate; see Observability.
