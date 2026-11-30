# Business publication MCP

Administrators publish claimable Businesses from Claude through an MCP server at
`<PUBLIC_APP_ORIGIN>/api/mcp`, distributed as the `tudo-macae` Claude plugin
([`plugins/tudo-macae`](../../plugins/tudo-macae)). Decided in #148 (D-PdM-05).
The retired editorial MCP host (`mcp.tudomacae.com.br`, [MCP edge runbook](mcp-edge-runbook.md))
stays retired; this surface lives on `www`.

## Authentication

The API Worker is the OAuth 2.1 authorization server, through Better Auth's
`@better-auth/oauth-provider` and `jwt` plugins in
[`apps/api-worker/lib/authentication.ts`](../../apps/api-worker/lib/authentication.ts).
Issuer: `<origin>/api/auth`. Tables: migration `0007_oauth_provider.sql`.

- Clients register themselves (RFC 7591, unauthenticated). Registration grants
  nothing: a person must sign in at `/conectar` and consent at `/conectar/permitir`,
  which only administrators reach.
- Access tokens are JWTs with audience `<origin>/api/mcp`. The endpoint verifies
  them locally and re-reads the account on every request: a disabled or
  non-administrator account gets `403`. No agent ever handles a credential.
- Discovery: `/.well-known/oauth-protected-resource/api/mcp` (RFC 9728) and
  `/.well-known/oauth-authorization-server/api/auth` (RFC 8414). The web Worker
  forwards both, the token endpoints and `/api/mcp` to the API Worker;
  [`httpProxy.ts`](../../src/integrations/authentication/httpProxy.ts) owns which
  paths skip the browser-origin check.

## Behavior

[`apps/api-worker/lib/mcp.ts`](../../apps/api-worker/lib/mcp.ts) serves stateless
Streamable HTTP (JSON responses, no SSE) and four tools over the existing
Classifieds capabilities with actor channel `mcp`:

| Tool | Capability |
| --- | --- |
| `list_activity_areas` | `categories.catalog`, active entries only |
| `find_business_duplicates` | `profiles.admin.duplicates` |
| `create_claimable_business` | `profiles.admin.create`; receipt plus canonical `path` |
| `get_claimable_business` | `profiles.admin.get` |

The domain refuses a duplicate confirmation on the `mcp` channel
(`machineDuplicateConfirmation`), and the tool schema omits the token: possible
duplicates stop for a person in `/admin/perfis/novo`. Idempotency keys and the
audit record (`advertiser_profile_administrative_activity`, `channel: "mcp"`)
come from the administration store unchanged. Each call logs
`business_publication_mcp_call` with the tool and outcome.

A created Business returns `x-classifieds-activity-areas`; the web Worker's
`/api/mcp` route invalidates those listings and strips the header.

## Release

Flagship boolean `business-publication-mcp` (owner: Beto; default off) gates
`/api/mcp` and its resource metadata; off answers `404`. The OAuth endpoints are
not gated. Enable it after the API Worker migration `0007` reaches production;
roll back by turning it off.

## Connecting

- Claude Code: `/plugin marketplace add BetoFrega/tudo-macae`, then
  `/plugin install tudo-macae@tudo-macae`.
- Claude apps: add a custom connector with URL `https://www.tudomacae.com.br/api/mcp`.

The first tool call opens the login and consent pages. Verify with
`pnpm run test:worker apps/api-worker/tests/authentication.runtime.test.ts -t "Claude connector|MCP endpoint"`.
