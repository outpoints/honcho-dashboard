# Honcho 3.8.0 compatibility and upgrade guide

## Compatibility decision

Most of Honcho 3.8.0 is experimental: ingest suggestions, the ingest organizer and
live source sync, the conclusion graph, and `GET /v3/experimental`. It also turns
3.7's auto workspaces and ingest API off unless the server sets
`EXPERIMENTAL_AUTO_WORKSPACES_ENABLED`. Plastic Labs asks clients not to put
experimental features in their UI or tools until they are announced stable, so the
dashboard has no page, option, capability or request for any of them, including the
3.7 ones. `scripts/honcho38.test.mjs` fails if a source file names one of their routes
or SDK methods, or creates a workspace with `auto: true`.

The stable part the dashboard uses is `total_kind` on every offset list page (#1619).
It keeps 3.0.x–3.7.x behavior unchanged.

- **List totals (#1619).** A page now says how to read its `total`: `exact`,
  `estimate` (a background count, with the server's cache on, past
  `PAGINATION_COUNT_LIMIT`), `at_least` (the limit plus one, or one more than the
  page's last row while a next page exists) or `at_most` (an empty page after the
  first). On a server that publishes the field, totals read as `950,040`, `≈950,000`,
  `100,000+` or `151+`, and `≤40`; page counts read `≈38,002` or `7+` until the last
  page. Before 3.8, 3.6's rule stays: anything past 100,000 reads as `100,000+`. The
  kind is used on Overview, Conclusions, a peer's conclusion list and session count,
  Peer compare, conclusion provenance and citations, Dreams, a session's stored
  conclusions and its transcript (which says LOAD_MORE without a count when the total
  is not exact). The per-level and per-viewpoint tab counts on a peer's conclusions are
  first-page counts and keep the 3.6 rule, which is true on every server.
- **Cursor pages.** SDK 2.11 reads every page after the first in cursor mode when the
  server sends `next_cursor`, so the full session and scope lists (`toArray()`) no
  longer skip or repeat rows while the list changes. The dashboard's own paged views
  still use page numbers.
- **Workspace configuration.** 3.8 adds an experimental `organizer` section. The
  settings dialog does not show it and keeps it as stored when it saves, on the
  replacing write 3.5+ uses.
- **SDK 2.11.0.** `npm pack` of 2.10.0 and 2.11.0 differs in the pagination,
  `cursor` on list calls, the experimental ingest and feature-list methods, and the
  version. Tests assert the `honcho-typescript/2.11.0` host header.
- **Diagnostics.** The schema map knows the 3.8 head `f56e3a1e49e8` and names its five
  intermediate revisions (`b7c1d9e4a2f6`, `b8c2e4f1a9d3`, `920fda077c7e`,
  `c4d9e1a7b2f6`, `34f66b471abf`) as between 3.7.0 and 3.8.0: a main-branch build on
  a 3.7 server, or a 3.8 upgrade that stopped. Honcho keeps 3.7.0 as the compatibility
  floor, so a 3.7.0 server on the 3.8 schema reads as a supported rollback. The 3.7
  ingest-table check is gone with the rest of the experimental UI.

### Detecting the feature

| Capability | Schema evidence |
| --- | --- |
| List total kinds | `Page_Conclusion_.total_kind` |

Without the evidence, a released 3.8.0 or later decides. An older or unparseable
version ignores a `total_kind` it receives and keeps the 3.6 rule. A build from main
that reports 3.7.0 but publishes the field gets the kinds.

## Server changes and dashboard impact

The parsed OpenAPI documents for `v3.7.0` and `v3.8.0` differ in 12 new paths (graph,
ingest suggestions, decisions and sync, `/v3/experimental`), 23 new schemas, `405` on
`POST /workspaces` and every ingest route, `total_kind` and `next_cursor` on every
`Page_*`, `organizer` on `WorkspaceConfiguration`, and a description of
`ScheduleDreamRequest.rebuild`.

| Honcho change | Dashboard impact |
| --- | --- |
| `total_kind` and `next_cursor` on offset pages; background counts past the limit with the cache on (#1619) | Totals and page counts read through the kind. SDK 2.11 walks full lists by cursor. |
| A page that ends its list reports its rows as `total`; a stale high total no longer walks clients past the end (#1619) | None beyond the kinds. |
| Auto workspaces and ingest off unless `EXPERIMENTAL_AUTO_WORKSPACES_ENABLED` (#1662) | None. The dashboard no longer offers them. |
| Ingest suggestions, organizer, live sync, decision log (experimental; #1626, #1630) | None, on purpose. |
| Conclusion graph (experimental; #1625, #1663) | None, on purpose. |
| `GET /v3/experimental` (#1662) | None. Nothing in the dashboard depends on an experimental feature. |
| `organizer` workspace configuration (experimental) | Kept as stored on save. |
| Message write receipts, `queue.receipt_id` (#1651) | None. Receipts are not in the API yet; the operator queries name their queue columns. |
| Dreams edit peer cards entry by entry; card rebuilds read session summaries (#1618) | None. DREAMS shows the card before and after as it always did. |
| `tenants.tier` dropped (#1657) | None. |
| Deriver fairness metrics removed (#1563) | None. The dashboard does not read Prometheus metrics. |
| `in_no_scope` session filter and bulk scope removal no longer slow down or time out (#1620, #1658) | None. Faster on large workspaces. |

## Upgrade procedure

1. **Back up** the database and deployment configuration.
2. **Upgrade API and deriver together** to the `v3.8.0` image and run Honcho's
   migration step. Six migrations follow 3.7.0's head: `b7c1d9e4a2f6` drops
   `tenants.tier`, `920fda077c7e` adds the write receipt tables and a nullable
   `queue.receipt_id`, and four add or change experimental ingest tables (with a
   backfill over auto workspaces only). Their indexes are on new, empty tables. From a
   3.6 server, 3.7's two migrations run first, and the 3.7 notes apply: 3.6 images
   are no longer rollback targets, and Representation History is kept until
   `DREAM_HISTORY_RETENTION_DAYS` is set.
3. **Leave `EXPERIMENTAL_AUTO_WORKSPACES_ENABLED` unset** unless you use the
   experimental ingest API. Existing auto workspaces keep working as workspaces.
4. **Reload the dashboard.** Diagnostics should show `f56e3a1e49e8 · matches server
   3.8.0`. Rolling back to 3.7.0 needs no restore: Honcho keeps 3.7.0 as the floor.

The dashboard update is safe on any supported server, and either order works. In a
read-only sweep of all 18 pages against the 3.8.0 sandbox, the released 1.5.0 image
had no failed request and no page error (it ignores the new fields). Its Diagnostics
does not know the 3.7 or 3.8 schema heads until it is updated.

## Verification

From `site/` with Node 24+:

```sh
npm run check
npm run start -- --hostname 127.0.0.1 --port 3108
# In another terminal, with an output directory outside the repository:
DASHBOARD_TEST_URL=http://127.0.0.1:3108 \
DASHBOARD_TEST_OUTPUT="$TMPDIR/honcho38-dashboard-review" \
node scripts/verify-honcho38-ui.mjs
```

`scripts/honcho38.test.mjs` covers the capability (3.8.0, 3.7.0, a main build with the
field, unknown and prerelease versions), the static check that no source file reaches
an experimental route or method, every kind's formatting and page count, kinds carried
through SDK 2.11 pages (and inferred for an older server's), raw pages passing
`total_kind` through, the `organizer` section surviving a settings save, and the 3.8
schema head, its five intermediate revisions and the 3.7.0 rollback floor.
`honcho-compatibility.test.mjs` adds 3.8.0 to the contract matrix.

`verify-honcho38-ui.mjs` drives the production build against synthetic 3.8.0,
main-branch, 3.7.0 and unknown-version servers with every request intercepted. It
checks an estimate and a lower bound on Overview, a lower bound below the limit and
its page count on Conclusions, a peer row's session count, an unverified server
ignoring the kinds, no IMPORTS page, no auto chip or option and a plain create body,
no request to an experimental route, and no unexpected requests, page errors or
horizontal overflow on a phone. The 3.2–3.7 suites still pass.

The same build was run against a real Honcho 3.8.0 API and deriver on the upstream
sandbox (mock model, synthetic data). The six 3.8 migrations ran on the sandbox's
existing database at first start. With 130 sessions in one workspace, Sessions listed
all of them, reading the second page in cursor mode. Overview and Conclusions read
`exact` totals, Diagnostics reported the 3.8 head, a workspace settings save kept the
stored `organizer` section, webhooks, a dated dream list and a search worked, and no
experimental route was requested. Honcho answered 405 to an auto workspace create and
to the ingest status with the setting off. A read-only sweep of all 18 pages had no
failed request and no page error, on this build and on the released 1.5.0 image.

## Known limitations

- An estimate or a lower bound past 100,000 needs the server's cache and a large list,
  which the sandbox does not have; the kinds were checked against synthetic pages.
- The tab counts on a peer's conclusions keep the 3.6 rule (see above).

## Sources

- [Honcho v3.8.0 release](https://github.com/plastic-labs/honcho/releases/tag/v3.8.0)
- [Tag comparison](https://github.com/plastic-labs/honcho/compare/v3.7.0...v3.8.0)
- [Pagination](https://github.com/plastic-labs/honcho/blob/v3.8.0/src/utils/pagination.py)
- [Experimental feature switches](https://github.com/plastic-labs/honcho/blob/v3.8.0/src/routers/experimental.py)
- [Write receipts migration](https://github.com/plastic-labs/honcho/blob/v3.8.0/migrations/versions/920fda077c7e_add_write_receipts.py)
- [Compatibility floor](https://github.com/plastic-labs/honcho/blob/v3.8.0/migrations/compat.toml)
- [TypeScript SDK changelog](https://github.com/plastic-labs/honcho/blob/v3.8.0/sdks/typescript/CHANGELOG.md)
