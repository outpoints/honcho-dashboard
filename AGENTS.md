# AGENTS.md — honcho-dashboard

## North star

A fast, privacy-first **operator dashboard for a self-hosted [Honcho](https://honcho.dev) memory server**, built with Next.js. Browse workspaces / peers / sessions / scopes / messages / conclusions, watch the reasoning (deriver) queue across the whole fleet, and chat with peers or the whole workspace using memory as context.

Every page talks to a real Honcho `v3` API. The product is mature: beyond a basic memory browser, it leans into operator and observability surfaces — Fleet, Reasoning internals, Instance/DB stats, Diagnostics, and throughput/heatmaps. The work now is **polish, craft, and divergent features**.

## Stack

- Next.js 16 (App Router, React 19, TypeScript strict) — Node `>=24`
- Tailwind CSS v4 with custom `@theme` tokens in `src/app/globals.css`
- Framer Motion (animations), Lucide (icons), Base UI (primitives)
- JetBrains Mono + VT323 fonts via `next/font/google`
- No state library yet — pages use `useState`. Bring in TanStack Query when wiring real fetches; do not pull Redux/Zustand without asking.

## Repo layout

```
.
├── site/                  # the Next.js app (everything below is relative to ./site)
│   ├── src/
│   │   ├── app/           # layout.tsx, page.tsx, globals.css
│   │   ├── components/    # AppShell, Header, Sidebar, atoms, ui/, pages/*
│   │   ├── lib/           # data.ts (mocks), nav.ts, utils.ts
│   │   └── types/         # honcho.ts (domain types)
│   ├── docs/research/     # BEHAVIORS / COLOR_AUDIT / DROPDOWN specs (read before changing UX)
│   └── public/            # images, fonts, seo
├── deploy/coolify/        # Coolify Service compose (docs: README, "Deploying behind Coolify / Traefik")
└── AGENTS.md              # this file
```

Routing is **hash-based inside `AppShell`** (`#/overview`, `#/workspaces`, …). Add new top-level screens by appending to `NAV_ITEMS` in `src/lib/data.ts`, adding a `RouteKey` in `src/types/honcho.ts`, and registering a page in `RENDER` inside `src/components/AppShell.tsx`. Don't switch to file-based routing without discussion — too much UI is wired through `AppShell`.

A link can name its workspace with `ws` (`#/messages?ws=agents&session=…`; `src/lib/workspaceLink.ts`). `WorkspaceLinkGate` in `AppShell` holds the page back, selects the workspace, then takes `ws` out of the address with `location.replace`. It selects only a workspace the non-creating `workspaces/list` read returns, because an SDK read creates a missing workspace; keep that check for anything else that takes a workspace id from the address. Peers keeps `ws` as its own filter (`peerWorkspaceFilter.ts`), which pins without switching.

## Commands (run inside `site/`)

| Command             | When to use                                  |
| ------------------- | -------------------------------------------- |
| `npm run dev`       | Local dev server (http://localhost:3000)     |
| `npm run lint`      | ESLint                                       |
| `npm run typecheck` | `tsc --noEmit`                               |
| `npm run build`     | Production build                             |
| `npm run capture:screenshots` | Capture PII-free repo screenshots (server required) |
| `npm run test`      | Focused Node tests                          |
| `npm run check`     | lint + typecheck + test + build (before commit) |

`npm run build` fails at `/_global-error` with `Cannot read properties of null (reading 'useContext')`? Your shell exports `NODE_ENV=development`. Unset it or run `NODE_ENV=production npm run build`.

## Releasing

Versioned with semver. The single source of truth is `site/package.json` (`version`);
keep the package lockfile version in sync.

To cut a release:

1. Bump `site/package.json` and its lockfile version in the **same commit** as the
   work being released.
2. Keep new changelog and release-note drafts in a temporary directory **outside
   the repository**. Do not add them to the README or `.github/release-notes/`.
   Include **What changed**, **Compatibility**, **Upgrade**, and any applicable
   **Known limitation** section. Existing historical changelogs can remain.
3. Run `npm run check` and commit.
4. After the commit is on `main`, tag it `vX.Y.Z` (strict semver, leading `v`) and push
   the tag. The GHCR workflow (`.github/workflows/docker-release.yml`) builds and
   publishes the multi-arch Docker image on native AMD64 and ARM64 runners, then
   assembles the release manifest — so **only tag once the release commit is merged**,
   and never reuse or move a published tag. If infrastructure interrupts a build,
   manually dispatch the same workflow with the existing immutable tag; it checks out
   that tag rather than rebuilding from the current branch.
5. Once the image succeeds, the GitHub Release workflow creates the release with
   generated notes. Apply the reviewed external draft with
   `gh release edit vX.Y.Z --notes-file /path/outside/repo/release-notes.md` and
   verify the published body. Never move the draft into Git to feed the workflow.

`1.0.0` is the first stable release. From here, use
standard semver: patch for fixes, minor for backward-compatible features, major for
breaking changes. Tagging publishes a public image — treat it as irreversible.

## Honcho API conventions

Honcho v3 uses **POST for list endpoints** (filter body in JSON), not GET. Endpoints we care about:

- `POST /v3/workspaces/list` · `POST /v3/workspaces` · `PUT /v3/workspaces/{id}` · `DELETE /v3/workspaces/{id}`
- `GET  /v3/workspaces/{id}/queue/status` (poll ~10s on workspace detail)
- `POST /v3/workspaces/{id}/schedule_dream` · `POST /v3/workspaces/{id}/search`
- `POST /v3/workspaces/{id}/peers/list` · `POST /v3/workspaces/{id}/peers`
- `POST /v3/workspaces/{id}/sessions/list` (+ messages, summaries, context)
- `POST /v3/workspaces/{id}/scopes` · `POST /scopes/list` · membership `add / list / remove` · `GET /status` (Honcho 3.1+)
- `POST /v3/workspaces/{id}/sessions/{session_id}/messages/upload` (multipart file upload)
- `POST /v3/workspaces/{id}/conclusions/list` · `POST /v3/workspaces/{id}/conclusions/query` (semantic search)
- `POST /v3/workspaces/{id}/chat` (Honcho 3.1 workspace-wide memory chat)
- `POST /v3/workspaces/{id}/peers/{peer_id}/chat` (peer dialectic; accepts a named scope on Honcho 3.1+)
- `POST /v3/workspaces/{id}/webhooks`

Auth is `Authorization: Bearer <token>` header — optional in local dev (`AUTH_USE_AUTH=false`).

The dashboard itself can optionally require a shared password (`DASHBOARD_PASSWORD` +
`DASHBOARD_SESSION_SECRET`, default off). It is cookie based because reverse-proxy basic auth
collides with the SDK's same-origin `Authorization` header. Pure logic lives in `src/lib/auth/`
(import-free, tested by `scripts/auth-*.test.mjs`); `src/proxy.ts` (Next 16's renamed
middleware) guards the data paths (`/api/*`, `/v3/*`, `/health`, `/openapi.json`) and must stay
free of Node-only imports. Its matcher must NOT cover `/api/honcho` or `/v3` (any letter case):
Next buffers only the first 10 MB of the body of any proxy-matched path and truncates silently,
which corrupts large Honcho uploads (`scripts/dashboard-server.test.mjs` pins this against a real
server). So every route handler calls `requireSession(req)` from `src/lib/auth/server.ts`, which
runs the cross-site write check and the session check and fails closed. The cross-site check
accepts any request carrying a dashboard header (`X-Honcho-Dashboard`, `X-Honcho-Base-Url`,
`X-Honcho-Token`; `hasDashboardRequestHeader` in `src/lib/auth/constants.ts`) and falls back to
`Sec-Fetch-Site`, then `Origin` against `Host`/`X-Forwarded-Host`, only for header-less writes;
new browser-side writes must send one of those headers, and `X-Honcho-Dashboard` is defined once
in `constants.ts` for both the login guard and the operator write route. New API routes must do the
same: new API routes must do the
same (`scripts/auth-routes.test.mjs` fails when a route under `src/app/api` other than
`auth/` and `healthz/` does not await it first). Keep `/api/healthz` and `/api/auth/*`
unguarded; the Docker health check uses `/api/healthz`.

API client lives in `src/lib/honcho/`. **Never hardcode the base URL or token in components** — read from the config store. Config is stored client-side in `localStorage` under `honcho-dashboard:instances` + `honcho-dashboard:activeId` (multi-instance).

`next build` inlines `process.env.NEXT_PUBLIC_*` into server code too, so the published
image cannot get runtime config that way. The default target comes from
`src/lib/honcho/defaultTarget.ts`: the server reads it at request time and `app/layout.tsx`
passes it to the browser in a meta tag. Keep that module's compatibility rules: the implicit
allowlist only grows, and only the untouched `default`/`local` seed is ever rewritten.
`HONCHO_PROXY_TOKEN` is a server-only bearer token for that default target: the proxy adds it
only when the request has no `X-Honcho-Token`, carries `X-Honcho-Base-Url` (so a cross-site
form post cannot borrow it), and the origin is the default; the layout advertises just a
`default-token-managed` flag. Never render or return its value. A value that is not a valid
header value counts as unset (one warning, never the value). Every browser-to-proxy call must
send `X-Honcho-Base-Url`, and send the saved token as `X-Honcho-Token`: the proxy ignores
`Authorization` when choosing between the user's token and the server's, so `getSdk` sets it in
`defaultHeaders`. Server-side probes that follow a redirect (`lib/operator/safeFetch.ts`) must
drop credential headers when it leaves the origin.

Use `@honcho-ai/sdk` 2.5.1+ for scopes, scope-aware search/context, peer scope
recall, and workspace chat. The raw scope-list call is reserved for the
side-effect-free compatibility probe; do not reintroduce raw 3.1 feature paths.

Maintain Honcho 3.1 compatibility alongside Honcho 3.2 through 3.8 support.
Do not build UI, capabilities or requests on Honcho's experimental features (3.7's
auto workspaces and ingest API; 3.8's ingest suggestions, organizer and sync, the
conclusion graph and `GET /v3/experimental`) until Plastic Labs announces them stable;
`scripts/honcho38.test.mjs` fails on a source file that reaches one. Workspace saves
keep the experimental `organizer` configuration section as stored.
Print REST list totals through `useListTotal()` and pass the page's `total_kind`
(3.8+, `HONCHO_38_FEATURES`) wherever the page is at hand. Message searches use
`getSdk(opts, ws, "search")`, which never retries and outlasts 3.7's search budget.
Conclusion attribution (`source_ids`, `times_derived`) is optional on the raw API;
the SDK supplies null/1 defaults for older servers. Preserve it with
`toApiConclusion` when mapping SDK search results. `includeEvidence` and single
conclusion/reasoning-tree APIs require 3.2+; do not enable them unconditionally.
Use `chatWithEvidence` to normalize the SDK's string/evidence response overloads.
Evidence is opt-in, tied to its answer, and means accessed records, not citations.
SDK 2.5.1 types evidence `observer_id`/`observed_id` as required, but Honcho 3.2.0
omits them. Keep the dashboard's `DashboardEvidence` compatibility type and validate
these fields only when present; never infer missing attribution from the chat target.
Honcho 3.2.1 returns `source_ids: []` for explicit conclusions; older servers can
return null or omit attribution. Preserve both and treat either as no parents.
Use `honcho.messages.get` for evidence text: SDK `session(id)` get-or-creates
the session and must not be used for this read-only lookup.
Use `provenance.ts` for one-level, paginated parent/backlink reads; do not recursively
fetch entire reasoning trees. New features fail closed on unknown server versions.
Honcho 3.5 features are gated by `HONCHO_35_FEATURES` in `capabilities.ts`: evidence in
the server's `/openapi.json` schema decides first and the version second, because a
server built from Honcho's main branch reports the last tag's version. Message
citations (`source_message_ids`) go through `citations.ts` and the same non-creating
`honcho.messages.get` read; a conclusion without citations is normal (derived levels,
and anything written before the server's upgrade).
`/deriver/metrics` requires 3.1.2+ and reports service-wide, not workspace metrics.
Before Honcho 3.5, workspace `PUT` merges top-level configuration keys, replaces each
section sent, and drops nulls; from 3.5 it replaces the whole stored configuration.
Build config bodies with `workspaceConfig.ts`: overlay form fields onto the stored
section and keep keys the form does not show, then send `workspaceConfigBody`, which
leaves cleared keys out on a replacing server and clears with `{}` or `""` otherwise
(the `workspaceConfigReplace` capability decides). Shared and
per-agent `custom_instructions` (3.3.0+) are gated by the `customInstructions` capability.
Session settings and members' session flags go through `sessionSettings.ts` (pure, tested by
`scripts/session-settings.test.mjs`). `PUT /sessions/{id}` get-or-creates and, on every supported
version, merges top-level keys while replacing each section sent: send only changed sections rebuilt
from the stored ones, re-read the session through the non-creating list read right before writing,
and refuse the save when anything changed since the form loaded. A session's top-level
`custom_instructions` cannot return to inherit once set. `PUT .../peers/{peer}/config` adds a
non-member to the session and cannot clear a flag, so offer it only for current members, on or off.
Never reach a session through the SDK's `session(id)` for reads or settings. The SDK's session list
returns camelCase configuration without legacy keys; `toApiSession` converts it back, and anything
that must see stored keys exactly reads the raw session. `DERIVED_ELSEWHERE` starts from a session's
current conclusions, and Honcho keeps premise IDs after a premise is deleted, so it finds nothing once
those are gone.
Operator SQL skips rows whose `deleted_at` is set wherever the column exists (`liveRows`
in `db.ts`). Failed deriver queue items exist only in the operator database: Honcho's
queue status counts them as completed, so never show a failed count without the DB.
Trace inspection reads the optional dashboard-host `HONCHO_TRACE_FILE` collector
export, independent of the selected API instance; preserve its bounded metadata-only projection.

Honcho 3.1-only UI must use `useHonchoCapabilities()` from
`src/lib/honcho/useCapabilities.ts`. A known pre-3.1 server must not receive
scope or workspace-chat requests. Keep upgrade (`404` / `405`), restricted-key
(`401` / `403`), and unknown-version states distinct, and preserve the existing
unscoped workflow in every case.

Repository screenshots must contain synthetic data only. Follow `docs/SCREENSHOTS.md`
before replacing any image referenced by the README.

## Working rules

- **Real before pretty.** Wire a page to the API before adding new UI flourishes. A working CRUD beats another mock dashboard tile.
- **Loading / empty / error states are not optional.** Every fetch path renders all three. AGENTS.md global rules apply: AI-generated code defaults to happy path — audit each new page for failure modes.
- **Don't delete the mocks.** Keep `src/lib/data.ts` until each page no longer imports from it; remove per-section as you migrate.
- **Follow the design guide.** `site/docs/research/DESIGN_GUIDE.md` is binding for every UI change — read it before touching components. Key rules: reuse `Panel`/`Modal`/atoms (never raw HTML controls or hand-rolled overlays), **all popups use `Modal`/`ConfirmModal` (never `window.prompt/confirm/alert`)**, booleans use `Checkbox` (not the broken `Toggle`), colors/type come from `@theme` tokens only, labels in `SCREAMING_SNAKE` and hints in sentence case. The `site-clone` branch is the canonical design baseline.
- **Mutations confirm before write.** Every create/update/delete/save against the live instance funnels through `useConfirm()` (`src/components/confirm.tsx`) and is gated by the `useWriteActions()` master toggle (`src/lib/writeActions.ts`, default off, set in CONFIG). Reads never confirm. New mutating UI must follow this — see DESIGN_GUIDE.md §4.
- **Hash router stays put** for now — too much UI is wired through `AppShell`; revisit only with discussion.
- **Run `npm run check` before reporting a task done.**

## Out-of-scope (for now)

- Tauri / desktop wrapper
- Auth UX beyond the bearer token and the optional single shared dashboard password (`DASHBOARD_PASSWORD`; no signup, users, roles, SSO or org management)
- New animations on pages still using mock data
- Switching to file-based routing or pnpm/Turbo monorepo

## Where to look first

- `site/src/components/AppShell.tsx` — routing + layout
- `site/src/lib/data.ts` — every mock you need to replace
- `site/src/types/honcho.ts` — domain types (extend, don't fork)
- `site/src/components/pages/*` — one file per route; this is where wiring happens
- `site/docs/research/DESIGN_GUIDE.md` — **binding** visual-system contract (read before any UI change); `BEHAVIORS / COLOR_AUDIT / DROPDOWN` — per-page + component specs

## Design context (impeccable)

- `PRODUCT.md` (repo root) — strategic context: register (`product`), users, purpose, brand personality, anti-references, design principles, accessibility commitments. Read it before design work.
- `DESIGN.md` (repo root) — visual system in impeccable format (palette, type, components), scanned from the real `@theme` tokens + components. The binding day-to-day contract is still `site/docs/research/DESIGN_GUIDE.md`; DESIGN.md is its strategic sibling for design tooling.
- The `/impeccable` skill reads both. Run `/impeccable critique <surface>` or `/impeccable audit <area>` for reviews; `/impeccable live` for in-browser variants (configured in `.impeccable/live/config.json`).

Operator DB writes are server-gated. The only direct database writes are the queue retry
`UPDATE`s in `src/lib/operator/db.ts`, reached via `POST /api/operator/db` (Honcho REST writes
go through the separate `/api/honcho` proxy). That route calls `requireSession()`, then `requireOperatorWrites()`, then
`requireDashboardHeader()` from `src/lib/operator/writes.ts` before anything else. The header
check is the CSRF guard: the UI sends `X-Honcho-Dashboard: 1`, a cross-origin page cannot add
it without a preflight, and the route must never gain an OPTIONS handler, CORS headers, or any
Origin/Host/Sec-Fetch-Site logic. `HONCHO_OPERATOR_WRITES` defaults to off and the client
write toggle is only UI. Any new
operator write must use the same guards, and `GET /api/operator/runtime` exposes
`writes_enabled` so the UI never offers a refused action. Do not describe the operator DSN
as strictly read-only. While writes are off the pool opens with `-c default_transaction_read_only=on`
(`src/lib/operator/pool.ts`). pg lets values in the DSN override config, so that option is
merged into the DSN's own `options`, never passed next to it. Poolers that refuse unknown startup
options (PgBouncer before 1.26 answers `unsupported startup parameter`) would otherwise take
every operator panel down on upgrade, so `withReadOnlyFallback` reopens the pool from the DSN
as given on that error, once, with one warning; keep that fallback and keep the code gate as
the guarantee.
