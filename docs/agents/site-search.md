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

Any other address the crawler reaches is never presented. Each public route declares
its type in `<meta name="search_result_type">` (`siteSearchResultTypeMeta`), which the
index extracts as a custom metadata field. A filtered search asks the provider for
those types; when that answer has no presentable page (pages indexed before they
declared a type), it repeats the search unfiltered and filters in the app. There is no own
synchronization, visibility check or ranking: the index refreshes at its native pace
and a result may briefly point to a page already withdrawn.

## Release flag

The PostHog flag `site-search` was removed after full adoption on 2026-10-24; search is always on.

Flagship boolean `site-search-own-index` (app `tudo-macae`, read by the site search
Worker's `FLAGS` binding) chooses which index answers `POST /search`:

- On: the own index answers, and `site_search_worker` carries `provider: "own-index"`.
  If the own index throws, the Worker logs `site_search_own_index` with the error name
  and AI Search answers with `fallback: true`.
- Off, missing, or with an evaluation `errorCode`: AI Search answers
  (`provider: "ai-search"`) and the own index runs in shadow mode.

Owner: Beto. Success signal: 3 days of `site_search_worker` with `provider: "own-index"`
and no rise in `provider-error`. Rollback: turn the flag off.
Removal: once the flag has stayed on through the success signal and Beto approves,
delete the flag, the AI Search path and the shadow mode together with the AI Search
instance (#340).

## Runtime configuration

| Variable | Where | Value |
| --- | --- | --- |
| `SITE_SEARCH_URL` | Web Worker runtime (`web-worker/productionVariables.ts`) | HTTPS origin of the search Worker, no path |

HTTPS is required; an `http` loopback origin is accepted for a local provider and
receives no runtime identity. Without `SITE_SEARCH_URL` every search reports
`unavailable`.

## Worker and index

`apps/site-search` receives `POST /search` `{ "query": "…" }` authenticated with a
Google-signed identity of `OIDC_SERVICE_ACCOUNT` for audience `OIDC_AUDIENCE`, the
same scheme as [the public article index](public-article-index.md). It calls the
`AI_SEARCH` instance binding with hybrid retrieval, `return_on_failure: false`, and
no query rewriting, reranking or generation, and answers `{ chunks, durationMs }`,
`429` for an exhausted allowance or `502` for other provider failures. The app
applies one 15-second deadline to identity, the search and its unfiltered retry
(`timeout`) and maps `503`/network failures to `unavailable`.

Intended AI Search instance `tudo-macae-site-search` (default namespace):

- website source `www.tudomacae.com.br`, discover parsing from sitemaps and links
  (Assuntos and institutional pages are not in the sitemap), no subdomains or
  external links;
- exclude `**/admin**`, `**/minha-conta**`, `**/redacao**`, `**/publicar**`,
  `**/busca**`, `**/midia**`, `**/api/**`, `**/*/editar`, `**/anunciante/**`;
- rendered pages (`use_browser_rendering: true`), no images;
- custom metadata `title`, `description` (Open Graph) and `search_result_type`
  (text), added after the routes declaring it are deployed so the reindex reads it;
- vector + keyword index with `rrf` fusion, no rewrite, no reranking, public
  endpoint disabled.

At about 460 sitemap URLs plus discovered pages, the first sync can exceed the
Workers Free allowance of 500 crawled pages per day and finish over more than one
day.

The binding requires the AI Search instance to exist. Normal Worker publication
follows [Production delivery](production-delivery.md), which reads the active
version back after publishing the tested `main` SHA.

`web-worker/productionVariables.ts` points `SITE_SEARCH_URL` at
`https://tudo-macae-site-search.frega.workers.dev` and binds `SITE_SEARCH`, which
carries calls to that origin (`web-worker/outboundBindings.ts`). As of 2026-09-27 the instance
exists with the configuration above (read back through the API), its first sync was
running without errors, and the deployed Worker answers 401 without a runtime
identity (`curl -X POST <origin>/search`).

The crawler stores a page's first chunk with YAML front matter; presentation uses
its `description` as the snippet and drops the streamed `Carregando...` fallback.

### Own index (replacing AI Search, #333)

The same Worker also holds the site's own index, which serves visitors when the
release flag above is on:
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
  request's `x-request-id` as `correlationId`. A taxonomy write or an identity deletion
  sends `{kind: "all"}`. A failed send is logged as `site_search_change_publish` and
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

Shadow mode: when AI Search answers (flag off) and did not replace a failed own-index
query, `POST /search` runs the same request
against the own index (`apps/site-search/hybridSearch.ts`: Vectorize top 50 and FTS5
bm25 top 50, fused by reciprocal rank) inside `waitUntil` and logs
`site_search_shadow` with top-10 page overlap, top-1 agreement and latency, never the
query or pages. Score the own index with the reference queries in
`apps/site-search/relevance` before it serves visitors.

Migrations in `apps/site-search/migrations` are applied by the operator
(`pnpm --filter site-search-worker run migrate`); delivery refuses to start while
one is pending.

## Telemetry

- Server: one `site_search` log per answered search with `outcome`, `filter`, `resultCount`,
  `durationMs` (app → Worker round trip), `providerDurationMs` (AI Search call),
  `service`, `environment`, `release` and the Cloud trace. Failures are
  `ERROR` (`WARNING` for `quota`); `empty` is `INFO`.
- Worker: `site_search_worker` with outcome, status class, chunk count, latency,
  `provider` (`ai-search` or `own-index`), `fallback` when AI Search replaced a failed
  own-index query, release and propagated `correlationId`; invocation logs stay disabled.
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
- AI Search, Workers AI and Browser Run consumption stays within the approved spending
  review; the account is on Workers Paid.
- A sync completes without errors and every result type carries `search_result_type`.
  The crawler reuses cached pages for up to `max_age`, so pages crawled before a
  metadata change keep the old metadata until that age expires.
- A search from the web Worker through its `SITE_SEARCH` binding reaches AI Search, and
  `site_search_worker` carries the caller's `x-request-id` as `correlationId`.
- Representative queries against the real index: known names and titles appear among
  the first results, intents ("conserto de celular", "obras no trânsito") return
  pertinent pages, and each `tipo` filter returns its type.
- Automated responsive, keyboard and accessible-name checks of the header entry,
  form, results, empty and failure states, per the journey matrix in
  `ACCESSIBILITY.md`.
- Queryable export of `site_search`/`site_search_worker` logs and PostHog events,
  sanitization and correlation, plus replay masking read back from PostHog.

Provider notes: creating a `web-crawler` instance with sitemap parsing and
`include_items` returned `7001 Internal Error`; the discover configuration above
succeeded, and browser rendering is enabled (2026-09-27).

Alerts and the dashboard were not part of this gate; see Observability.
