---
name: publish-businesses
description: Publish a batch of claimable Businesses (Negócios reivindicáveis) to Tudo Macaé through its MCP server, with duplicate checks, idempotent receipts and read-back verification.
---

# Publish claimable Businesses

The `tudo-macae` MCP server acts as the administrator who connected it. The
first tool call opens the browser login and consent; only administrators pass.

For each Business in the batch, in order:

1. Resolve `activityAreas` ids with `list_activity_areas`; never guess an id.
2. Run `find_business_duplicates` with the title and contacts. With any
   candidate, skip creation and record the Business as `review in /admin`.
3. Call `create_claimable_business` with an `idempotencyKey` derived from the
   batch and the Business (`<batch>-<slug>`). Reuse the same key on any retry,
   so a repeated call returns the same receipt (`replayed: true`) instead of a
   second Business.
4. A `possibleDuplicate` refusal means another record appeared since step 2:
   record it as `review in /admin`, as in step 2. The tool cannot confirm
   duplicates; a person decides them at `/admin/perfis/novo`.
5. Read it back with `get_claimable_business` and compare title, contacts,
   activity areas and `source.url` with the input.

Done when every Business has one row: `created` with `profileId`, `path` and
read-back result, or `review in /admin` with its candidates, or the tool error.
Report that table to the person.
