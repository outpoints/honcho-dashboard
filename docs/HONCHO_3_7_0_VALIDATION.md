# Honcho 3.7.0 compatibility and upgrade guide

## Compatibility decision

Honcho 3.7.0 adds webhook event subscriptions, caller-set session join times,
filters on the dream list and a time budget for message search, and keeps
Representation History indefinitely by default. It also adds auto workspaces and
the ingest API, both experimental. The dashboard uses the stable additions where it
already had a matching screen and keeps 3.0.x–3.6.x behavior unchanged.

Auto workspaces and the ingest API are left out on purpose. Plastic Labs asks
clients not to put experimental features in their UI or tools until they are
announced stable, and 3.8.0 turns them off unless the server sets
`EXPERIMENTAL_AUTO_WORKSPACES_ENABLED`. The dashboard has no page, option or request
for them; an auto workspace is listed like any other.

- **Webhook event types (#1581).** Each endpoint shows what it receives (`all events`
  or its list). NEW_WEBHOOK and the per-endpoint **EVENTS** dialog choose ALL_EVENTS
  or specific types, read from the server's schema (3.7.0 offers `queue.empty`).
  Honcho keys endpoints by URL, so EVENTS registers the same URL again: a list
  replaces the stored one and ALL_EVENTS sends `null`, which resets it to every type.
  Registering a URL that is already listed says it will change that endpoint. TEST_EMIT
  still reaches every endpoint.
- **Session join times on workspace import (#1613).** Search from a peer's
  perspective returns only messages created at or after the peer joined the session,
  and before 3.7 a member always joined when it was added, so messages imported with
  their original dates were hidden from it. On 3.7, IMPORT (workspace copy) creates
  each session with `joined_at` for every member and every message author: the
  session's start, the earlier of its creation and its first message. Honcho never
  returns a member's join time, so the original is not known. On older or unverified
  servers the import plan warns that copied messages will not be found that way.
- **Dream day filters (#1604).** DREAMS gains FROM and TO day fields (UTC, inclusive)
  sent as `filters.started_at`, kept in the hash (`#/dreams?from=&to=`). A reversed
  range is refused before any request. On older servers the fields are hidden and a
  link carrying them says the list is not limited.
- **Retention (#1590).** On 3.7 the DREAMS key and empty states no longer speak of a
  30-day window: history is kept until the server sets `DREAM_HISTORY_RETENTION_DAYS`.
  Saving a peer card on 3.7 also deletes the versions of that card dreams recorded,
  and the SAVE_PEER_CARD confirmation says so.
- **Search time budget (#1637).** A message search that runs past
  `DB_SEARCH_STATEMENT_TIMEOUT_MS` (60 s by default) now fails with a 504. SEARCH no
  longer retries a failed search and waits 70 seconds, past Honcho's budget, instead
  of the SDK client's usual 30 seconds with one retry, which had started a second copy
  of a slow search. A 504, or the dashboard giving up, explains the budget and how to
  narrow the search. A peer's message search shows the same explanation.
- **SDK.** 2.10.0 adds `joinedAt` and dream `filters`. The dashboard now uses 2.11.0
  (see the [3.8.0 guide](HONCHO_3_8_0_VALIDATION.md)).
- **Diagnostics.** The schema map knows the 3.7 head `7dbf160eb7c9` and treats
  `0e32bf9d5a22` as a revision between 3.6.2 and 3.7.0 (a main-branch build on a 3.6
  server, or a 3.7 upgrade that stopped). Because Honcho raised its compatibility floor
  to 3.7.0, a 3.6 server on the 3.7 schema is flagged as an unsupported rollback.

### Detecting the features

| Capability | Schema evidence |
| --- | --- |
| Webhook event types | `WebhookEndpoint.event_types` |
| Session join times | `SessionPeerConfigInput.joined_at` |
| Dream list filters | `DreamRunList.filters` |
| History kept by default | `DreamRun.pruned_at` described as unset by default |
| Peer card clears history | `PUT /peers/{peer_id}/card` description names Representation History |

Without the evidence, a released 3.7.0 or later decides. An older or unparseable
version fails closed: no join-time, event-type or dream-filter request is sent. A
server built from `main` between 3.6.1 and 3.7.0 can carry webhook event types alone,
and gets exactly that.

## Server changes and dashboard impact

The parsed OpenAPI documents for `v3.6.2` and `v3.7.0` differ in eight ingest paths,
23 new schemas (the `Ingest*` models and `SessionPeerConfigInput`), `auto` on
`Workspace` and `WorkspaceCreate`, `event_types` on `WebhookEndpoint` and
`WebhookEndpointCreate`, `filters` on `DreamRunList`, and descriptions on dream
retention. `v3.6.1` and `v3.6.2` publish the same API.

| Honcho change | Dashboard impact |
| --- | --- |
| Auto workspaces and ingest (experimental) | None, on purpose. `auto` on a workspace response is ignored. |
| Webhook event types (#1581) | Endpoint subscriptions shown and edited. |
| `joined_at` on session members (#1613) | Workspace import sets join times. Member flag edits are unchanged (they never send it). |
| Dream list `filters` (#1604) | DREAMS day range. |
| `DB_SEARCH_STATEMENT_TIMEOUT_MS` (#1637) | Search no longer retries, waits past the budget, and explains a 504. |
| History kept indefinitely; card writes delete recorded cards (#1590) | Copy on DREAMS and the peer-card confirmation. |
| `tier` dropped from `/v3/tenants` (#1636) | None. The dashboard does not use the tenant registry. |
| `deriver_queue_items_processed` counts dream and deletion items (#1629) | None. The dashboard does not read Prometheus metrics. |
| Messages and their queue rows written in one transaction (#1612, #1621) | None. An upload or import batch that fails on the server is no longer half saved; the import still treats a failure it cannot attribute as unknown and stops. |
| Deadlock fixes for new peers and member changes (#1589, #1594, #1616) | None. Concurrent session edits from the dashboard and another client stop failing with 500. |
| Structured output unwrapped from proxy tool calls (#1586) | None. Fewer errored queue items on REASONING with OpenAI-compatible proxies. |

## Upgrade procedure

1. **Back up** the database and deployment configuration. Rolling back means
   restoring it: Honcho's `migrations/compat.toml` now names 3.7.0 as the oldest
   release that runs against the 3.7 schema, so 3.6 images are no longer supported
   rollback targets once the migrations ran.
2. **Check retention.** `DREAM_HISTORY_RETENTION_DAYS` now defaults to unset, which
   keeps Representation History forever. If you relied on the old 30-day pruning, set
   it explicitly. A set value must be 1 to 3650; an empty value or `0` stops Honcho
   from starting.
3. **Check the search budget.** `DB_SEARCH_STATEMENT_TIMEOUT_MS` (default 60000, `0`
   disables) bounds every message search. A lower `statement_timeout` on the database
   or role still applies.
4. **Upgrade API and deriver together** to the `v3.7.0` image and run Honcho's
   migration step. Both migrations are DDL only (a nullable column on
   `webhook_endpoints`; `workspaces.auto_enabled_at` and three new tables) and skip
   what already exists, so a build from `main` that already ran `0e32bf9d5a22` runs
   only `7dbf160eb7c9`.
5. **Reload the dashboard.** Diagnostics should show `7dbf160eb7c9 · matches server
   3.7.0`.

Upgrading the dashboard first is safe: on a 3.6 server none of the new requests are
sent, and its behavior there is unchanged except that SEARCH no longer retries a failed
search.

## Verification

From `site/` with Node 24+:

```sh
npm run check
npm run start -- --hostname 127.0.0.1 --port 3108
# In another terminal, with an output directory outside the repository:
DASHBOARD_TEST_URL=http://127.0.0.1:3108 \
DASHBOARD_TEST_OUTPUT="$TMPDIR/honcho37-dashboard-review" \
node scripts/verify-honcho37-ui.mjs
```

`scripts/honcho37.test.mjs` covers schema-first detection (3.7.0, 3.6.2, a main build
with webhook event types only, unknown and prerelease versions), the subscribable event
types read from the schema, webhook bodies (`null` for every type, a list, the URL alone
before 3.7), the 3.7 webhook request shape through the proxy and a plain workspace
create body, dream day filters in the hash and the request (and their absence on older
servers), the SDK's dream filter body, join times (earliest timestamp, zone-less
timestamps as UTC, future and missing times dropped), the import plan, its warning and
the session body with message authors, the search client that never retries, the 504
and timeout text, and the 3.7 schema probes including the rollback floor.
`honcho-compatibility.test.mjs` adds 3.7.0 to the contract matrix.

`verify-honcho37-ui.mjs` drives the production build against synthetic 3.7.0, 3.6.2,
main-branch, unknown-version and regular-workspace servers with every request
intercepted. It checks that there is no IMPORTS page, no auto chip or option and no
ingest request, a plain create body, webhook event types shown and edited with exact
bodies, the dream day range in the request, the peer-card history note, the search 504
text, and no unexpected requests, page errors or horizontal overflow on a phone.

The same build was run against a real Honcho 3.7.0 API and deriver on the upstream
sandbox (mock model, synthetic data). Both migrations ran on the sandbox's existing 3.6
database at first start. Through the dashboard, webhook event types were set and reset
to every type, the dream list accepted the day range, Diagnostics reported the 3.7
head, and a search returned. Honcho accepted a session created with a past `joined_at`
and refused one in the future.

## Known limitations

- Honcho does not return a member's join time, so a copied session gives every member
  the session's start. A member that joined late in the source can find earlier messages
  in the copy.

## Sources

- [Honcho v3.7.0 release](https://github.com/plastic-labs/honcho/releases/tag/v3.7.0)
- [Tag comparison](https://github.com/plastic-labs/honcho/compare/v3.6.2...v3.7.0)
- [Webhook event types migration](https://github.com/plastic-labs/honcho/blob/v3.7.0/migrations/versions/0e32bf9d5a22_add_webhook_endpoint_event_types.py)
- [Compatibility floor](https://github.com/plastic-labs/honcho/blob/v3.7.0/migrations/compat.toml)
- [TypeScript SDK changelog](https://github.com/plastic-labs/honcho/blob/v3.7.0/sdks/typescript/CHANGELOG.md)
