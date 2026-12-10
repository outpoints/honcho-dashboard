# Honcho Self-Hosted Dashboard

A self-hosted operator dashboard for [Honcho](https://honcho.dev). Built with Next.js 16,
Tailwind CSS v4, Framer Motion, and the official [`@honcho-ai/sdk`](https://www.npmjs.com/package/@honcho-ai/sdk).

The Next.js app lives in [`site/`](./site).

![Honcho Self-Hosted Dashboard — Overview](docs/overview.png)

> The current dashboard in the dark "Memory Console" theme, using synthetic Honcho 3.2 fixtures.
> All displayed data, including messages, conclusions, and traces, is generated demo data.
> See [`docs/SCREENSHOTS.md`](docs/SCREENSHOTS.md) for the repository's capture and
> privacy checklist.

|  Fleet — workspace queues and instance backlog  |  Reasoning — backlog and expandable tasks  |
| :-------------------------------------: | :-----------------------------------------------: |
|        ![Fleet](docs/fleet.png)         |          ![Reasoning](docs/reasoning.png)         |

|  Chat — peer/workspace modes and answer evidence  |  Conclusions — browsing, search, and provenance  |
| :---------------------------------------------: | :--------------------------------------: |
|             ![Chat](docs/chat.png)              |   ![Conclusions](docs/conclusions.png)   |

|  Search — hybrid retrieval within a named scope  |  Session upload — attributed document ingestion  |
| :--------------------------------------------: | :------------------------------------------------: |
|          ![Search](docs/search.png)            |       ![Session upload](docs/session-upload.png)    |

|  Provenance — parent premises and derived conclusions  |  Diagnostics — optional LLM and embedding call traces  |
| :---------------------------------------------------: | :---------------------------------------------------: |
| ![Conclusion provenance](docs/provenance.png) | ![Call traces in Diagnostics](docs/diagnostics.png) |

**Context — scope-aware assembly with aligned controls**

![Context layers and preview using synthetic Honcho data](docs/context.png)

Chat evidence and provenance require Honcho 3.2+; evidence peer attribution requires
3.2.1+. Backlog requires 3.1.2+. Shared and per-agent custom instructions in
workspace configuration require 3.3.0+.
Call traces use an optional collector export configured on the dashboard host.

## Features

Organized into four sections that mirror the sidebar.

**Monitor** — read-only operator dashboards.

- **Fleet** — every workspace on the instance at a glance, with live deriver-queue status (total / done / active / pending) across the whole fleet, polled every 10s, plus service-wide backlog metrics on Honcho 3.1.2+. The default landing screen.
- **Overview** — per-workspace dashboard: peer / session / workspace / conclusion counts, a message-throughput chart (1H / 6H / 24H / 7D), a 52-week conclusion-activity heatmap, recent sessions, and instance status.
- **Instance** — live server state: health, endpoint, workspace age, runtime, database (size, connections, pgvector), vector columns, largest tables, and per-workspace queue status.
- **Diagnostics** — composite health probes (Honcho API + database + operator), a config readout, recent server logs, and filtered LLM/embedding call traces from an optional collector export.

**Explore**

- **Workspaces** — browse workspaces as cards; create, edit configuration, and delete against the live API. On Honcho 3.3.0+, the configuration form also edits shared custom instructions and per-agent overrides for the deriver, summaries, dreams, peer cards, and dialectic chat. **EXPORT** saves a workspace (peers, sessions with per-peer settings and timestamped messages, conclusions, scopes) as one JSON file without writing to Honcho. **IMPORT** replays an export from this dashboard or from Hombre, or merges another workspace on the instance, after a preview: existing peers are reused unchanged, conflicting sessions are skipped or copied with an `-imported` suffix, and messages can be stored without queuing reasoning.
- **Peers** — filter by id, workspace, and type (user / agent); rows show conclusion counts and last activity (with the operator DB) and open one at a time. An open peer shows its card the way Honcho structures it (identity, attributes, relationships, standing instructions; lines without Honcho's prefixes shown as written), editable with format warnings, then its conclusions by level and by whose view, with provenance (WHY), text filtering, and message search. `#/peers?peer=workspace/id` opens a peer directly. **COMPARE** puts two peers side by side: cards, representations, shared sessions, and what each knows about the other.
- **Sessions** — browse every paginated Honcho session, then search and sort (most recent / oldest message, most / fewest messages, newest / oldest created) and filter by status (active / idle / archived); expand for peers, summaries, and the conversation itself (latest first, one line per message, a line opens in place, LOAD_MORE pages back); clone a session, add / remove peers, or upload PDF / JSON / text documents as messages. On Honcho 3.5+, each session shows the scopes it belongs to, and a scope filter narrows the list to one scope or to sessions in no scope. A session's **LEARNING** tab shows what Honcho learns from its new messages: conclusions, summaries (and how often), dreams and peer card use, each with the value in effect and whether it comes from the session, the workspace or the server default; custom instructions with Honcho's own source labels (3.3+); which members Honcho observes and who builds a view of whom; the session's queue; and how many conclusions are filed under it. With write actions on, the settings and member flags are edited in place, reviewed, confirmed, saved once and read back. Rows with conclusions off show **LEARNING_OFF**, and a learning filter finds them.
- **Messages** — read-only. Every message in a workspace, latest first, grouped by session: consecutive messages from one session form a group under a header with its time span, message and token counts, and peers. Select a header to collapse that session (every group of it closes; the choice lasts for the browser tab, and EXPAND_ALL reopens them). It follows new messages live, checking every 5 seconds while the tab is visible: at the top you see them arrive; scrolled down, you stay on the same line and a count shows how many arrived above. With the operator DB, text search runs on the server over the whole workspace. Session and peer filters stay in the link, and LOAD_MORE pages back 50 at a time. READ_SESSION or the session picker shows one session as a single list; without the operator DB, the page reads one session at a time through the Honcho API.
- **Scopes** — create named visibility boundaries, add or remove member sessions, and monitor asynchronous backfill/reconciliation state and copied-document counts. On Honcho 3.5+, the registry shows each scope's session count, and several members can be removed at once (one request per 100 sessions; Honcho removes all of a request or none). Requires Honcho 3.1.0+ and a workspace- or admin-level key.
- **Search** — Honcho-native hybrid keyword/vector search across a workspace, named scope, session, or peer, with Honcho relevance / newest / oldest ordering plus UTC date, metadata, and result-limit filters.
- **Conclusions** — browse the workspace's derived facts (paginated), run semantic search scoped to an observer→observed pair, and create or delete conclusions. On Honcho 3.2+, inspect parent conclusions, derivation counts, and backlinks to other derived conclusions. On Honcho 3.5+, the inspector also shows the messages an explicit conclusion was derived from, and an opened message line (Messages, Sessions) lists the conclusions that cite it under **CITED_BY**. Deleted conclusions stay in a **TRASH** for the current browser tab, where RESTORE recreates one as a new explicit conclusion. `#/conclusions?session=<id>` (or a session chip on a conclusion) narrows the list to one session; with write actions on, conclusions can be selected by page or the whole session and deleted together. On Honcho 3.2+, **DERIVED_ELSEWHERE** finds conclusions that cite the session's conclusions but are filed under another session or none, one level deep. Run it before deleting: it starts from the session's own conclusions.

**Memory**

- **Reasoning** — the deriver queue that builds peer representations: queued / processing / completed / failed tiles, expandable tasks with parsed and raw payloads, a task-type breakdown, and a config readout; filter by status / type, retry failed tasks, or schedule a dream.
- **Dreams** — Honcho 3.6's Representation History, read as a diff. A summary line above the list says what needs a look on the loaded page (failed, possibly stuck, forgotten conclusions, changed peer cards, runs new since your last visit), and each count filters the list (`#/dreams?show=forgotten`). Runs that started together are grouped under their start time, one line each with `+added ~rewritten −forgotten` counts, so a conclusion lost outright never looks like a routine rewrite. A run shows its status only when it needs attention: failed, interrupted, running, or running far longer than the others (flagged as possibly stuck, with polling slowed), and changes of state are announced to screen readers. Open a run for its changes in risk order, FORGOTTEN, REWRITTEN, then ADDED (folded after five): a rewrite shows the new text over the old, each conclusion carries its level icon, its sources and INSPECT, and peer-card lines that changed value read as one change. A conclusion a later dream removed opens that dream with the conclusion marked, and every run has a copyable link (`#/dreams?run=<id>`). Filter by observer and observed peer, and on Honcho 3.7+ by the UTC days a run started. HOW_TO_READ explains the markers, levels, card, pruned and the stuck rule. A peer row's **DREAMS** opens its history. Requires Honcho 3.6.0+ and a workspace- or admin-level key.
- **Context** — assemble LLM-ready context from a peer's card, conclusions, summaries, and messages, with a token budget, per-layer toggles, a live preview, and optional scope-backed representation/card recall.
- **Chat** — memory-augmented dialectic chat with peer and workspace-wide modes, a mutually exclusive session/scope recall boundary, and a chosen reasoning level. Answers stream, with a typing indicator until the first words arrive (from Honcho 3.5 the answer usually arrives in one piece once Honcho has gathered its context); requested evidence arrives when the answer finishes. Opt into Honcho 3.2 evidence to inspect accessed conclusions, messages, tool calls, and the reasoning trace ID for each answer.

**Setup**

- **Webhooks** — register and remove webhook endpoints, queue a test event, and view event processing activity. On Honcho 3.7+, each endpoint shows and can change the event types it receives. Confirm delivery at your receiver; queue completion alone is not a delivery receipt. Honcho needs `WEBHOOK_SECRET` configured on its server and a reachable public receiver.
- **Integrations** — reference guides for connecting agents (MCP, Claude Code, and others) to Honcho, with config examples pre-filled with your live endpoint.
- **Config** — manage multiple Honcho connections (stored in `localStorage`), test a connection, switch the active instance, flip the write-actions master toggle, and log out when a dashboard password is set.

**Cross-cutting**

- **Multi-instance** — point the dashboard at several self-hosted Honcho servers and switch between them; optional bearer-token auth, entered per browser under **CONFIG** or held once on the server for the default instance (`HONCHO_PROXY_TOKEN`).
- **Optional login** — one shared password (`DASHBOARD_PASSWORD`) in front of every data route and the Honcho proxy, with a signed cookie session; off by default, nothing changes without it. See [Authentication (optional)](#authentication-optional).
- **Safe by default** — a master **write-actions** toggle (off by default) hides the create / update / delete controls on the workspace, peer, session, conclusion, reasoning, and webhook screens; each confirms before writing to the live instance. Reads never confirm.
- **Operator DB layer** — richer views (throughput, heatmap, per-session / per-peer stats, webhook queue activity, log tail) come from an optional operator database connection, and degrade gracefully to the Honcho API when it isn't configured. Reads work with read-only credentials; retrying reasoning tasks is off by default and requires `HONCHO_OPERATOR_WRITES=true` plus queue update permission.
- **Resilient UI** — loading / empty / error states on every data path, in a dark "Memory Console" theme. The sidebar and status bar show instance health and the workspace's queue progress with when it last refreshed (icons and words, not color alone), plus a SCHEDULE_DREAM shortcut when writes are enabled. With the operator DB, they also show how many queue items failed, linking to Reasoning filtered to the failed tasks; Honcho's API does not report failures, so without the DB nothing is shown.

## Architecture

Three layers, each with a single job:

1. **`@honcho-ai/sdk` — native data flows.**
   Workspaces, peers, sessions, messages, conclusions queries, contexts, chat, queue
   status, dream scheduling, scopes, scope-aware recall, workspace chat, and search use
   the SDK directly. The dashboard currently targets SDK 2.5.1+ (locked to 2.11.0).
   Searches use a separate client that never retries and outlasts Honcho's own search
   time budget.
   See `site/src/lib/honcho/sdk.ts` for the per-(instance, workspace) client cache.

2. **A thin raw client — only for verified SDK gaps.**
   File: `site/src/lib/honcho/client.ts`. Each raw transport is labeled with its gap reason:
   - `/health`, `/openapi.json` — not in SDK
   - Workspace `list / create / delete` — the SDK is workspace-scoped and
     get-or-creates on first use, which is the wrong UX for management screens
   - Workspace-wide conclusion `list / query / delete` — SDK organizes
     conclusions by `(observer, observed)` peer pair
   - Session file upload — SDK multipart requests omit the per-instance
     proxy header, so the raw transport preserves the selected upstream safely
   - Evidence message lookup — a direct GET avoids the SDK session helper's
     get-or-create side effect when reading a deleted session's history
   - Instance backlog — `/deriver/metrics` is not exposed by the SDK
   - One read-only scope-list compatibility probe — deliberately bypasses the
     SDK's workspace get-or-create behavior when version metadata is unavailable
   - Webhook `list / create / delete / test` — no SDK methods
   - Named-scope key minting (`POST /v3/keys`) — no SDK method
   - Workspace export / import — non-creating session, message, and peer reads,
     and create bodies that keep stored config keys and message `created_at`
     exactly; the SDK's typed configs and `session(id)` get-or-create don't
   - Peer representation for COMPARE — the SDK's `peer(id)` get-or-creates first
   - Session settings, members' session flags, summaries and the session queue —
     the SDK's `session(id)` get-or-creates and its typed configs drop stored keys;
     a settings save must re-read the session without creating it first

3. **Operator modules — for self-hosted runtime, db, config, logs, diagnostics.**
   `site/src/lib/operator/*` + `site/src/app/api/operator/*` route handlers.
   These are the metrics Honcho's REST API does not expose (uptime, db size,
   pgvector status, throughput timeseries, log tail, etc.). They read the same
   Postgres database Honcho uses. The one write is opt-in: retrying failed
   reasoning tasks runs `UPDATE` on Honcho's `queue` table, and only when
   `HONCHO_OPERATOR_WRITES=true` (enforced server-side) with a DB role that has
   `UPDATE` on `queue`. Use a read-only role otherwise. While writes are off the
   connection also asks Postgres to enforce it (`default_transaction_read_only=on`
   as a startup option, merged with any `options` already in your DSN). A pooler
   that refuses unknown startup options (PgBouncer before 1.26) gets the DSN as
   given instead, with one warning in the container log; writes stay refused in
   code. To keep Postgres enforcing it through PgBouncer, upgrade to 1.26 or add
   `default_transaction_read_only` to its `track_extra_parameters`. This is about
   the database connection only: the Honcho REST screens still create, update and
   delete through the `/api/honcho` proxy when the in-app write toggle is on.
   Every module degrades to `{ available: false, reason: ... }` when its
   configuration env var is not set, so the UI renders cleanly without them.

   | Module                  | Env required                  | What it exposes |
   |-------------------------|-------------------------------|-----------------|
   | `runtime`               | none (`HONCHO_RUNTIME_START_TS` optional) | dashboard uptime, Node version, optional Honcho uptime, `writes_enabled` (state of `HONCHO_OPERATOR_WRITES`) |
   | `db`                    | `HONCHO_DATABASE_URL` (`HONCHO_OPERATOR_WRITES` to allow queue retries) | db size, pgvector status, table sizes, throughput buckets, 52-week heatmap, conclusion stats |
   | `logs`                  | `HONCHO_LOG_FILE`             | tail of Honcho log file (JSON or plain) |
   | `traces`                | `HONCHO_TRACE_FILE`           | bounded, metadata-only LLM and embedding CloudEvents records |
   | `config`                | none                          | safe env-var snapshot (secrets redacted) |
   | `diagnostics`           | combines all of the above     | composite probe with timings and per-category status |

### Request routing

The browser never talks to Honcho directly — every Honcho call goes through the same-origin
proxy at `/api/honcho/[...path]` so there is no CORS dance and so the proxy can enforce a
**server-side allowlist** of upstream Honcho URLs (`HONCHO_PROXY_ALLOWED_BASES`). This applies
to both the SDK and the raw client; SDK `/v3/*` requests are rewritten to the same proxy.

## Quick start (local dev)

```bash
cd site
npm install
cp .env.example .env.local   # set NEXT_PUBLIC_HONCHO_BASE_URL
npm run dev
```

Open <http://localhost:3000>.

## Quick start (Docker)

```bash
cp docker-compose-example.yml docker-compose.yml   # your local copy (gitignored)
cp .env.example .env                               # set your Honcho URL + (optional) DB
docker compose up -d                               # pulls ghcr.io/outpoints/honcho-dashboard
```

The template pulls the prebuilt image from GHCR — update later with
`docker compose pull && docker compose up -d`. To build from source instead, uncomment
the `build:` block in the Compose file and run `docker compose up --build`.

`HONCHO_BASE_URL` is read when the container starts, so the prebuilt image needs no
rebuild: it becomes the proxy's default upstream and the instance any new browser starts
on. Because the proxy makes the request, use the address the dashboard host can reach;
phones and other devices only need to reach the dashboard. Browsers still on the untouched
`local` → `http://localhost:8000` instance from an older image move to it automatically.
Instances you created or edited under **CONFIG** are never changed. To use other Honcho
servers, add them under **CONFIG** and list them in `HONCHO_PROXY_ALLOWED_BASES`.

`HONCHO_PROXY_TOKEN` (optional) is a server-side bearer token the proxy sends to Honcho when
a request carries none, so browsers need no token under **CONFIG**. It applies only to the
default base URL (never to other allowlisted servers), a token entered in **CONFIG** overrides
it, and it never reaches the browser. The proxy adds it only to requests that carry an
`X-Honcho-Base-Url` header (every dashboard call does), so a page on another site cannot use it
with a plain cross-site form post. Anyone who can reach the
dashboard can still use it through the proxy: **whenever you set `HONCHO_PROXY_TOKEN`, also set
`DASHBOARD_PASSWORD`**, or keep the dashboard on a private network. A value containing a line
break or another character that is not valid in an HTTP header is ignored, with a warning in the
container log (the value is never logged).

A `docker-compose-example.yml` template is included at the repo root. Copy it to
`docker-compose.yml` (which is gitignored, so your local edits stay local). To wire the
operator modules, set these in the environment that runs Compose:

```bash
HONCHO_BASE_URL=http://honcho:8000              # base URL the dashboard proxies to
HONCHO_DATABASE_URL=postgresql://...            # Postgres DSN (operator/db); read-only role recommended
HONCHO_OPERATOR_WRITES=                         # true = allow retrying reasoning tasks (UPDATE on queue)
HONCHO_LOG_FILE=/var/log/honcho/honcho.log      # mounted in container (operator/logs)
HONCHO_RUNTIME_START_TS=2026-05-22T00:00:00Z    # optional, lets us report Honcho uptime
HONCHO_PROXY_ALLOWED_BASES=http://honcho:8000   # multi-instance allowlist
HONCHO_PROXY_TOKEN=...                          # optional bearer token for the default base URL
```

To require a login (off by default), also set these; details in
[Authentication (optional)](#authentication-optional):

```bash
DASHBOARD_PASSWORD=...                 # shared password; empty/unset = no login
DASHBOARD_SESSION_SECRET=...           # REQUIRED with a password, >= 32 chars (openssl rand -base64 48)
DASHBOARD_SESSION_TTL_HOURS=168        # optional session lifetime, default 7 days (minimum 1 minute)
DASHBOARD_TRUSTED_PROXIES=1            # optional: reverse proxies in front, for the login rate limiter
```

The dashboard container exposes port `3000`. If you co-locate it with Honcho on the same
Docker network, the proxy can talk to Honcho via the internal service name.

## Deploying behind Coolify / Traefik

[Coolify](https://coolify.io) runs raw-compose "Services" behind its own Traefik proxy, which
terminates TLS. `deploy/coolify/docker-compose.yml` is a ready-made Service for the dashboard.

1. **Create the Service.** Project → **+ New** → **Service** → **Docker Compose Empty**, paste
   the contents of `deploy/coolify/docker-compose.yml`, and save. Pin the image tag (or digest)
   in the `image:` line if you do not want `:latest`.
2. **Set the domain.** On the `dashboard` service, type the domain (e.g.
   `https://dashboard.example.com`). The `SERVICE_FQDN_DASHBOARD_3000` variable in the file makes
   Coolify create the Traefik router and certificate for it, forwarding to container port `3000`.
3. **Fill in the variables Coolify lists.** `HONCHO_BASE_URL` is required; the proxy allows it
   on its own. `HONCHO_PROXY_ALLOWED_BASES` is only needed to let the proxy reach extra Honcho
   servers you add under **CONFIG**. `HONCHO_DATABASE_URL`, `HONCHO_OPERATOR_WRITES` and
   `DASHBOARD_PASSWORD` are optional.
4. **Session secret.** `DASHBOARD_SESSION_SECRET` is generated by Coolify
   (`SERVICE_PASSWORD_64_DASHBOARDSESSION`); you do not set it. Rotate it in the Service's
   environment to log everyone out.
5. **Deploy.**

The auth and write variables (`DASHBOARD_*`, `HONCHO_OPERATOR_WRITES`, `HONCHO_PROXY_TOKEN`)
and the `/api/healthz` health check need dashboard 1.5.0 or later. On an older image the
container stays unhealthy and Coolify never routes to it, so pin `1.5.0` or newer.

### Reaching a Honcho Service on the same server

Coolify puts each Service on a Docker network named after its uuid. To use service names
instead of the public URL, uncomment the `networks:` blocks in the compose file and set `name:`
to the uuid of your Honcho Service (visible in its URL). Keep `default` in the dashboard's list
so Coolify's proxy can still reach it. Then, for a stock Honcho Compose file:

```bash
HONCHO_BASE_URL=http://api:8000
HONCHO_DATABASE_URL=postgresql://dashboard_ro:...@database:5432/postgres
```

### Read-only database role

The operator modules only need `SELECT`. Create a dedicated role in Honcho's Postgres instead of
reusing the `postgres` superuser:

```sql
CREATE ROLE dashboard_ro LOGIN PASSWORD '...';
GRANT CONNECT ON DATABASE postgres TO dashboard_ro;
GRANT USAGE ON SCHEMA public TO dashboard_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO dashboard_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO dashboard_ro;
```

If you set `HONCHO_OPERATOR_WRITES=true` (the queue retry actions), also grant:

```sql
GRANT UPDATE ON queue TO dashboard_ro;
```

### Forwarded headers

- **`DASHBOARD_TRUSTED_PROXIES=1`.** Traefik appends the connecting address to
  `X-Forwarded-For`; the login rate limiter reads the last entry, which is the one your proxy
  added. Anything to its left is client-supplied. Raise the number if another proxy sits in
  front of Traefik (`2` for Cloudflare). The session cookie is marked `Secure` from
  `X-Forwarded-Proto`. The dashboard's own writes carry a header that marks them as its own, so
  the cross-site check does not depend on `Host`; for anything else it trusts `Sec-Fetch-Site`
  when the browser sends it and otherwise compares `Origin` with `X-Forwarded-Host` (then
  `Host`). Traefik sets both forwarded headers.
- **Do not add basic auth in front.** The Honcho SDK in the browser sends
  `Authorization: Bearer <token>` to the dashboard's own origin; a Traefik `basicauth`
  middleware wants that same header for its own credentials and answers `401` to the Bearer
  token, breaking every Honcho call. Use `DASHBOARD_PASSWORD`, which is cookie based.

### Plain Traefik (no Coolify)

Start from `docker-compose-example.yml`, drop the `ports:` mapping, put the container on a
network shared with Traefik, and add labels. Replace the host, entrypoint and resolver names
with yours:

```yaml
    labels:
      - traefik.enable=true
      - traefik.http.routers.honcho-dashboard.rule=Host(`dashboard.example.com`)
      - traefik.http.routers.honcho-dashboard.entrypoints=websecure
      - traefik.http.routers.honcho-dashboard.tls=true
      - traefik.http.routers.honcho-dashboard.tls.certresolver=letsencrypt
      - traefik.http.services.honcho-dashboard.loadbalancer.server.port=3000
```

## Quick start (Unraid)

An Unraid Community Applications template is included at [`templates/honcho-dashboard.xml`](templates/honcho-dashboard.xml).

### Installation via Template URL
1. In the Unraid web interface, open the **Docker** tab and find **Template repositories**
   (the **Docker Repositories** sub-tab on recent versions). Add this repository and save:
   ```text
   https://github.com/outpoints/honcho-dashboard
   ```
2. Click **Add Container** and pick **Honcho-Dashboard** from the **Template** dropdown.
   If it isn't listed, load the template directly from the Unraid terminal, then repeat this step:
   ```bash
   wget -O /boot/config/plugins/dockerMan/templates-user/my-Honcho-Dashboard.xml \
     https://raw.githubusercontent.com/outpoints/honcho-dashboard/main/templates/honcho-dashboard.xml
   ```
3. Set your configuration:
   - **Network:** Select your custom Docker network (e.g. `proxynet` or `br0`) if communicating with Honcho via container hostname.
   - **WebUI Port:** Default is `3002` (mapped to container port `3000`).
   - **Honcho Proxy Base URL:** URL of your Honcho server (e.g. `http://honcho-aio:8000` or `http://192.168.1.5:8000`). New browsers start on this instance.
   - **Proxy Allowed Bases:** Optional. Add other Honcho servers you plan to use under **CONFIG**. The Proxy Base URL is always allowed.
   - **Auth token:** If your Honcho server has `AUTH_USE_AUTH=true`, either set **Proxy Token** so every browser gets it for the Proxy Base URL (then also set **Dashboard Password**, since anyone who can reach the dashboard can use the token), or add the token to the instance under **CONFIG** in each browser.

### Pairing with `honcho-aio` (Advanced Diagnostics)
To enable the database metrics (throughput heatmap, table sizes) and live log tailing when paired with `honcho-aio`:
- **Database Connection:** Set `HONCHO_DATABASE_URL` to your PostgreSQL connection string:
  ```text
  postgresql+psycopg://postgres:<PASSWORD>@honcho-aio:5432/honcho
  ```
  *(Ensure `honcho-aio` has `POSTGRES_ALLOW_REMOTE=true` enabled).*
- **Retrying reasoning tasks (optional):** Set **Operator Writes** (`HONCHO_OPERATOR_WRITES=true`)
  to let the dashboard re-queue failed tasks. This is the dashboard's only direct database write,
  an `UPDATE` on Honcho's `queue` table, so the DSN's role needs `UPDATE` on `queue`. Leave it
  unset (and use a read-only role) to only observe. Scripts calling `POST /api/operator/db`
  themselves must send `X-Honcho-Dashboard: 1`, the header the dashboard uses to mark its own
  writes.
- **Live Logs:** Set host path for `Honcho Log File Mount` to your `honcho-aio` log directory:
  - Host Path: `/mnt/user/appdata/honcho-aio/logs/honcho.log`
  - Container Path: `/honcho.log` (Read-only)
  - `Honcho Log File Container Path`: `/honcho.log`

## Authentication (optional)

By default the dashboard has no login of its own: anyone who can reach its port can use the
proxy and the operator routes (`/api/operator/*`, which can expose Postgres statistics, log
tails and the redacted environment). Set a single shared password to protect all of it.

| Variable | Meaning |
| --- | --- |
| `DASHBOARD_PASSWORD` | Enables authentication when non-empty. Unset or empty keeps the previous open behavior. Changing it ends every existing session. |
| `DASHBOARD_SESSION_SECRET` | **Required** when the password is set, at least 32 characters. Signs the session cookie (together with the password). There is no default and it is never derived from the password. Rotating it ends every existing session. |
| `DASHBOARD_SESSION_TTL_HOURS` | Optional session lifetime in hours. Default `168` (7 days); values below one minute are raised to one minute. Lowering it also shortens sessions that were issued under a longer value; raising it never extends them. |
| `DASHBOARD_TRUSTED_PROXIES` | Optional number of reverse proxies in front of the dashboard (default `1`, max `10`). Only used to pick the client address for the login rate limiter; see below. |

Generate a secret with:

```bash
openssl rand -base64 48
```

If `DASHBOARD_PASSWORD` is set but the secret is missing or shorter than 32 characters, the
server logs the problem once and every protected request fails with HTTP `500`
(`DASHBOARD_SESSION_SECRET must be set (>=32 chars) when DASHBOARD_PASSWORD is set`).

**Why not reverse-proxy basic auth?** The dashboard's Honcho SDK client sends
`Authorization: Bearer <token>` to the same origin, which collides with a basic-auth
`Authorization` header. The guard is therefore cookie based: the login screen posts the
password to `/api/auth/login`, which sets an `HttpOnly`, `SameSite=Lax` cookie
(`honcho_dashboard_session`, `Secure` when the request arrives over HTTPS or with
`X-Forwarded-Proto: https`). The cookie is never forwarded to Honcho.

What is protected when a password is set:

- `/api/*` (including the Honcho proxy and every operator route), `/v3/*`, `/health` and
  `/openapi.json` answer `401 {"error":"authentication required"}` without a valid session.
- The page itself (`/`) still loads so it can show the login screen; it contains no data.
- Always reachable: `/api/auth/status`, `/api/auth/login`, `/api/auth/logout`,
  `/api/healthz` (unauthenticated `{"ok":true}`, used by the container health check),
  `/_next/*` and `/favicon.ico`.
- **CONFIG** shows a **LOGOUT** button while authentication is enabled.

Limits to know about:

- **Rate limit.** Failed logins are limited to **10 per client address and 30 across all
  clients, per rolling 15 minutes** (then `429` with `Retry-After`). Both are sliding windows:
  each failure stops counting 15 minutes after it happened, a successful login does not count,
  and attempts are counted as they arrive so concurrent guesses cannot slip past. The limiter
  is **in memory and per process**: it resets on restart and is not shared between replicas.
- **Why the overall cap.** Without a reverse proxy a client chooses its own `X-Forwarded-For`
  and could rotate its "address" forever. The cap bounds guessing to 30 attempts per 15 minutes
  (about 2,900 a day) whatever the headers say.
- **The trade-off.** A sustained flood of wrong passwords (30 per 15 minutes from any mix of
  addresses) keeps *new logins* blocked, yours included, until it stops. Existing sessions keep
  working. A single client cannot cause this alone: it is stopped at its own 10, which leaves
  room under the 30.
- **Which address is "the client".** The limiter keys on the **last** entry of
  `X-Forwarded-For` (the address your reverse proxy appended), or the n-th from the right when
  `DASHBOARD_TRUSTED_PROXIES=n` (use `2` for e.g. Cloudflare in front of Traefik). Everything
  to the left of that entry is supplied by the client and ignored. Falls back to `X-Real-IP`,
  then to a single shared `unknown` bucket. The limiter is only as good as the header your
  proxy sets:
  - Traefik and Caddy append to `X-Forwarded-For` by default. **nginx does not**: plain
    `proxy_pass` sends no `X-Forwarded-For`, so every client reaches the dashboard from the
    proxy's own address and shares one bucket, and a single attacker can lock everyone out for
    15 minutes by guessing. Add `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`
    to the `location` block.
  - With **no** reverse proxy, a client that sends no `X-Forwarded-For` is keyed on its real
    connection address (Next.js fills the header from the socket), but a client can send its
    own header and rotate the value to evade the limit. Put the dashboard behind a correctly
    configured proxy, or rely on a strong password; the overall cap still applies.
- **Sessions are stateless.** Logging out only clears the cookie in that browser: a captured
  cookie stays valid until it expires. To invalidate every session at once, change
  `DASHBOARD_PASSWORD` or `DASHBOARD_SESSION_SECRET` and restart: the signing key is derived
  from both. A session is also refused when its expiry is further away than the current
  `DASHBOARD_SESSION_TTL_HOURS`, so lowering the lifetime cuts existing sessions down to it
  (a 7-day session under a new 24-hour setting stays valid only for its last 24 hours).
- **Expiry.** When a session expires while the app is open, the next request returns the
  guard's `401` (marked with an `x-dashboard-auth: required` header) and the dashboard shows
  the login screen again; a Honcho `401` (bad API key) is not affected.
- **Cross-site writes.** While authentication is on, `POST`/`PUT`/`PATCH`/`DELETE` requests
  are checked for cross-site origin. Every write the dashboard makes carries one of its own
  headers (`X-Honcho-Base-Url`, `X-Honcho-Token` or `X-Honcho-Dashboard: 1`), which a page on
  another site cannot add without a CORS preflight the dashboard never answers, so those pass
  whatever `Host` your proxy sends. A write without any of them is rejected with `403` when the
  browser marks it cross-site (`Sec-Fetch-Site`) or, on plain HTTP where browsers send no
  `Sec-Fetch-Site`, when its `Origin` does not match `Host` / `X-Forwarded-Host`. Scripts that
  post to the dashboard from another origin should send `X-Honcho-Dashboard: 1`.
- **Container health check.** Compose files copied before 1.5.0 probe `/api/operator/runtime`,
  which answers `401` once a password is set, so the container shows as unhealthy. Change the
  path to `/api/healthz` (the image's own `HEALTHCHECK` already uses it).
- The unauthenticated page does not include the default Honcho URL; it appears after login.
- This is one shared password, not user accounts, roles or SSO. Serve the dashboard over
  HTTPS when it is reachable beyond a trusted network.

## Repo layout

```
.
├── site/                       # Next.js application
│   ├── src/
│   │   ├── app/
│   │   │   ├── api/honcho/[...path]/route.ts   # same-origin proxy w/ allowlist
│   │   │   └── api/operator/{runtime,db,config,logs,diagnostics}/route.ts
│   │   ├── components/         # AppShell + pages
│   │   ├── lib/
│   │   │   ├── honcho/         # sdk.ts, client.ts (gaps), adapters.ts, config.ts, useQuery.ts
│   │   │   └── operator/       # runtime.ts, db.ts, logs.ts, config.ts, diagnostics.ts, client.ts
│   │   └── types/honcho.ts
│   ├── docs/research/          # BEHAVIORS / COLOR_AUDIT / DROPDOWN specs
│   ├── Dockerfile              # multi-stage build (node:24-alpine, standalone output)
│   ├── .env.example
│   └── package.json
├── docker-compose-example.yml  # template → copy to docker-compose.yml (gitignored)
├── deploy/coolify/             # Coolify (Traefik) Service compose; see "Deploying behind Coolify / Traefik"
├── docs/                        # PII-free product screenshots + capture policy
├── AGENTS.md
├── .github/workflows/          # CI runs inside site/
└── LICENSE                     # GPL-3.0
```

## Scripts (run inside `site/`)

| Command             | Description                |
| ------------------- | -------------------------- |
| `npm run dev`       | Start the dev server       |
| `npm run build`     | Production build           |
| `npm run capture:screenshots` | Capture the synthetic README image set |
| `npm run start`     | Run the production build   |
| `npm run lint`      | ESLint                     |
| `npm run test`      | Focused Node tests         |
| `npm run typecheck` | TypeScript check (no emit) |
| `npm run check`     | lint + typecheck + test + build |

`npm run build` fails at `/_global-error` with `Cannot read properties of null (reading 'useContext')`? Your shell exports `NODE_ENV=development`. Unset it or run `NODE_ENV=production npm run build`.

## Stack

- **Next.js 16** (App Router, React 19, TypeScript strict, standalone output)
- **`@honcho-ai/sdk`** v2.5 for native Honcho data flows
- **`pg`** for the operator DB connection (read-only unless `HONCHO_OPERATOR_WRITES=true`)
- **Tailwind CSS v4** with custom `@theme` tokens
- **Framer Motion** for entrance / hover / tap / layout animations
- **Lucide React** icons
- **JetBrains Mono** + **VT323** fonts via `next/font/google`

## Routes

Hash-based router inside `AppShell`, in sidebar order: `#/fleet`, `#/overview`, `#/instance`,
`#/diagnostics`, `#/workspaces`, `#/peers`, `#/sessions`, `#/scopes`, `#/messages`, `#/search`, `#/conclusions`,
`#/reasoning`, `#/dreams`, `#/context`, `#/chat`, `#/webhooks`, `#/integrations`, `#/config`.
`#/fleet` is the default landing route.

A link can name its workspace with `ws`, so a tool outside the dashboard can open a page in the
right one: `#/messages?ws=<workspace>&session=<session id>` shows that session's messages
whichever workspace the browser had selected. The dashboard switches to the workspace, opens the
page and takes `ws` out of the address. It switches only to a workspace the instance lists; for
any other it stays where it is and says so. On `#/peers`, `ws` is still that page's own filter
and does not switch.

## Honcho version compatibility

The dashboard preserves its established workspace, peer, session, message,
conclusion, search, peer-chat, and unscoped-context flows on Honcho 3.0.x.
Features introduced by Honcho 3.1 are capability-gated:

- Released dashboard 1.1.1 used `@honcho-ai/sdk` 2.4.0 and was exercised end to
  end against a live self-hosted Honcho 3.1.0 instance, including search, chat,
  context assembly, scope membership, and scope backfill/reconciliation.
- A parseable `/openapi.json` version is authoritative. Known pre-3.1 servers
  receive no scope or workspace-chat requests; those controls show a clear
  `Requires Honcho 3.1+` state instead.
- If an instance omits or customizes its version metadata, the dashboard makes
  one read-only scope-list probe for the active workspace. `404` / `405` means
  unsupported, while `401` / `403` means the server supports scopes but the
  active key needs workspace- or admin-level access.
- Network failures and other ambiguous responses fail conservatively: 3.1-only
  controls remain disabled without affecting older dashboard workflows.

The dashboard uses `@honcho-ai/sdk` 2.11.0 for **Honcho 3.2.1–3.8.0** while
retaining the existing 3.0.x/3.1 workflows and 3.2.0 evidence/provenance. Conclusion responses retain optional
`source_ids` (parent conclusion IDs) and `times_derived` attribution, including
semantic-search results. On verified 3.2+ servers, **INCLUDE_EVIDENCE** collects
evidence for the next peer or workspace answer. **SHOW_EVIDENCE** expands the
conclusions, message references (with on-demand text), successful tool calls, and
trace ID that Honcho returned. These are accessed records, not proof that an answer
used them. Default chat still works on 3.1 without requesting evidence.

On Honcho 3.2.1+, evidence conclusions display **OBSERVER → OBSERVED** directly
from each returned record, including different peer pairs in workspace chat.
Older responses remain usable and explicitly identify missing attribution; the
dashboard never infers a pair from the chat target. Both legacy `null` and 3.2.1's
empty `source_ids: []` are accepted as no recorded parents for explicit conclusions.

**PROVENANCE** on a conclusion or evidence record opens a read-only inspector with
derivation count, parent conclusions, and workspace-wide derived conclusions.
Links navigate one level at a time, with Back navigation, paginated parents and
children, and explicit unavailable/deleted-parent states. Neither provenance nor
evidence requests run when the server version is unknown or below 3.2.

**INSTANCE_BACKLOG** on Fleet and Reasoning reads `/deriver/metrics` on verified
3.1.2+ servers. It shows service-wide work estimates, oldest pending age, eligible
and claimed units, pending items/embeddings, dreams due, and measurement age. Do
not add these values across workspaces or replicas; the work estimate is not an ETA.

Compatibility is checked against the tagged
[Honcho 3.2.2 release](https://github.com/plastic-labs/honcho/releases/tag/v3.2.2)
and its API schemas. Automated contract fixtures cover 3.0.x/3.1/3.2.0/3.2.1/3.2.2 chat and
conclusions, proxy-routing headers, missing or malformed attribution fields, restricted-key
errors, and provider-unavailable responses (`503`). Evidence and provenance were
also verified through the dashboard against an isolated real Honcho 3.2.0 server,
using a mock model and synthetic data. Post-upgrade live 3.2.1 checks passed for
peer/workspace chat, evidence attribution, message reads, provenance, and backlog.
See [3.2 verification details](docs/HONCHO_3_2_VALIDATION.md),
the [3.2.1 live verification](docs/HONCHO_3_2_1_VALIDATION.md), and the
[3.2.2 compatibility and upgrade guide](docs/HONCHO_3_2_2_VALIDATION.md).
The 3.2.2 review covers tagged source and synthetic fixtures, not live integration
verification. Its API contracts and SDK are unchanged. The server upgrade adds a
non-concurrent peer-session index migration that blocks writes to `session_peers`
while it builds. Langfuse's new Agent Graph and richer traces are backend/exporter
features, separate from the dashboard's metadata-only trace inspector.
After upgrading your server, smoke-test Fleet, Conclusions/search, Chat,
Scopes/context, and the operator DB panels against your migrated data and model.

Honcho 3.3.0 support is covered by the
[3.3.0 compatibility and upgrade guide](docs/HONCHO_3_3_0_VALIDATION.md). Saving a
workspace configuration now keeps every key the form does not show, so 3.3
per-agent instructions set by another client survive a save, and a field reset to
its default is cleared on the server. The instruction fields appear only on
verified 3.3.0+ servers. Session clone warns on older servers, where the clone
source could come from a same-named session in another workspace. The 3.3.0
migration builds a trigram index on `messages` about 1.5× the table's size, and a
`SUMMARY_MODEL_CONFIG__MAX_OUTPUT_TOKENS` below the new 6000-token summary cap
stops Honcho from starting. Check both before upgrading.

Honcho 3.4.0 support is covered by the
[3.4.0 compatibility and upgrade guide](docs/HONCHO_3_4_0_VALIDATION.md). The
dashboard moves to `@honcho-ai/sdk` 2.7.0. Workspaces, peers, and sessions show the
server-assigned **UID** when the server returns one, and pasting a UID into peer or
session search finds it. On verified 3.4.0+ servers with authentication enabled, the
Scopes page mints **named-scope keys** for the selected scope; the key is shown once
and never stored. Diagnostics compares the database's Alembic revision with the
server version and flags INVALID indexes left by a timed-out concurrent build,
including the five 3.4 queue indexes and the `btree_gin` dependency. The trace
inspector reads dream and dialectic agent runs, including 3.4's iteration-limit,
write-window, and working-notes counters. The 3.4 migration builds its queue indexes
concurrently with a 60-minute limit; images from 3.2.2 onward still run against the
new schema.

Honcho 3.5.0 support is covered by the
[3.5.0 compatibility and upgrade guide](docs/HONCHO_3_5_0_VALIDATION.md). The
dashboard moves to `@honcho-ai/sdk` 2.8.0. Each 3.5 feature is detected from the
server's `/openapi.json` schema first and the version second, so a server built
from Honcho's main branch (which reports the last release's version) gets exactly
the features it has. Saving a workspace configuration sends the whole configuration
on every server; on 3.5, where Honcho stores exactly what is sent, cleared settings
are left out instead of being sent as empty values. Sessions show their scopes and
filter by scope, the Scopes registry counts sessions and removes members in bulk,
and conclusions link to the messages they cite in both directions. Diagnostics knows
the 3.5.0 schema head. Both 3.5.0 migrations only add a table and nullable columns.

Honcho 3.6.1 support is covered by the
[3.6.1 compatibility and upgrade guide](docs/HONCHO_3_6_1_VALIDATION.md). The
dashboard moves to `@honcho-ai/sdk` 2.9.0 and adds **Dreams**, a page for 3.6's
Representation History, detected from the server's schema like the 3.5 features.
From 3.6, Honcho counts list totals only up to `PAGINATION_COUNT_LIMIT` (100,000 by
default), so a larger total shows as **100,000+**. Deleting a conclusion or session
on 3.6 also deletes its copy in dream history, and the confirmations say so.
Diagnostics knows the 3.6 schema head, tells a stopped upgrade from a main-branch
build, and checks the deriver's new `queue_item_batches` table and triggers (3.6
refuses to start without them), the tenant-scoped message search indexes and their
`btree_gin` dependency, and whether the operator database role can see every
tenant's rows. The Reasoning page's token totals join messages by tenant and id,
because 3.6 drops the index on message id alone. Upgrading from 3.5 runs 14
migrations. Use 3.6.1, whose tenant migration no longer blocks reads and writes.

Honcho 3.7.0 support is covered by the
[3.7.0 compatibility and upgrade guide](docs/HONCHO_3_7_0_VALIDATION.md). Webhook
endpoints show and change their event types, DREAMS filters by the days a run started,
and copying a workspace sets each session member's join time so search from a peer's
perspective finds the copied history. Search no longer retries a failed search and
waits past Honcho's new 60-second search budget, explaining a 504 when it runs out.
Features are detected from the server's schema like the 3.5 and 3.6 ones. Diagnostics
knows the 3.7 schema head. Both 3.7 migrations are DDL only, but Honcho now names 3.7.0
as the oldest image that runs against the new schema, so back up before upgrading: a
rollback is a restore. Representation History is now kept until
`DREAM_HISTORY_RETENTION_DAYS` is set.

Honcho 3.8.0 support is covered by the
[3.8.0 compatibility and upgrade guide](docs/HONCHO_3_8_0_VALIDATION.md). The
dashboard moves to `@honcho-ai/sdk` 2.11.0 and reads each list page's new
`total_kind`, so a background count shows as an estimate (**≈950,000**) and a bound
as one (**151+**) instead of an exact-looking number. Diagnostics knows the 3.8 schema
head and its five intermediate migrations. 3.7.0 stays the rollback floor.

Honcho's experimental features are left out on purpose: auto workspaces and the
ingest API (3.7), ingest suggestions and live sync, the conclusion graph, and the list
of experimental features (3.8). Plastic Labs asks clients not to build on them until
they are announced stable, so the dashboard has no page, option or request for them.
A workspace's experimental `organizer` configuration is kept as it is when you save
the workspace's settings.

For the **server upgrade**, apply Honcho's Alembic migrations using its deployment
procedure before starting the upgraded services. The 3.2 tag adds the
`document_sources` table with a background reconciler backfill; the dashboard's
existing SQL queries do not depend on the legacy source-link storage. Source
installs also require Python 3.13+ (changed in Honcho 3.1.1). The dashboard update
does not upgrade the server or run its migrations. Honcho 3.2 also tightens
peer/session-key permissions on peer and session creation; use a workspace/admin
key for the operator dashboard's management workflows.

### Optional call traces

Diagnostics **CALL_TRACES** reads `HONCHO_TRACE_FILE`: a collector's CloudEvents
JSONL export on the dashboard host. Configure Honcho's trace collector separately;
ordinary application logs and reasoning JSONL are not this stream. Each line must
contain a CloudEvent or a compact array of CloudEvents. Supported event types are
`llm.call.traced` and `embedding.call.traced`, schema v1/v2.

On Honcho 3.2.2, Langfuse requires `TELEMETRY_ENABLED=true` and its normal
credentials/configuration; the removed `LANGFUSE_EXPORTER_MODE` is ignored.
CloudEvents payload tracing is a separate opt-in and collector setup. Enabling
Langfuse does not populate this dashboard's trace file. Review the telemetry
destination and sensitive-payload handling before enabling either integration.

For Docker, set `HONCHO_TRACE_FILE=/honcho-traces.jsonl` and add a read-only bind
mount from your collector export to that path (see `docker-compose-example.yml`).
For local development, set the path in `site/.env.local`. Restart the dashboard
after changing server environment variables. This source stays fixed when the
selected Honcho instance changes; inspect SOURCE and WORKSPACE for attribution.

Search by workspace/session/trace/source-message ID, filter call type or outcome,
and inspect duration, retry attempts, provider/model, agent, correlation IDs, and
content references. The server returns only allowlisted metadata, never prompts,
content events, signatures, or tool arguments. Reads are capped at the last 2 MiB
and 200 records; filters operate within that window. The panel works with v1
archives, displays missing fields as unrecorded, and reports malformed/omitted
records. This optional collector setup is independent of chat evidence/provenance.

## Known quirks

- **Peer rows query the DB per row on expand.** Each peer card lazy-loads its
  message count, conclusion count, and conclusion list with one
  `operator/db` query when the row expands — and peer rows default to expanded.
  This is fine for the typical workspace (a handful of peers), but a workspace
  with hundreds of peers will issue that many queries on load. If you point the
  dashboard at such a workspace, switch to a batched page-level query
  (`GROUP BY` peer) like `dbSessionStats` does.
- **Operator panels degrade without a DB connection.** Metrics Honcho's REST
  API doesn't expose — throughput chart, 52-week heatmap, db size/uptime,
  per-session message/token counts, per-task reasoning records, webhook
  queue history, and per-peer message/conclusion stats — come from the
  `HONCHO_DATABASE_URL` operator layer (read-only except the opt-in retry
  action, see `HONCHO_OPERATOR_WRITES`). Without it those panels show
  an "operator DB unavailable" state; everything backed by the SDK still works.
- **`conclusions` is not a physical table.** Honcho's REST `conclusions`
  resource is stored in the `documents` table; conclusion *type* is the `level`
  column (`explicit` / `deductive` / `inductive` / `contradiction`) and *frequency*
  is `times_derived`. Operator queries probe `documents` (falling back to
  `conclusions`) and adapt to `*_name` vs `*_id` join columns across Honcho
  versions.
- **Messages have no per-message status.** The original mock UI showed
  `completed` / `skipped` / `processing` chips per message; live Honcho messages
  carry no such field, so the Messages/Sessions views show token counts instead.
  Per-task reasoning status lives in the `queue` table and is surfaced on the
  Reasoning page.
- **Some original controls map to features Honcho doesn't expose.** Session
  *archive*, webhook *per-event filters* / per-endpoint failure counts, and the
  reasoning *pause / process-all* buttons have no public API, so they were
  dropped rather than faked. Webhook endpoints are registered by URL only.

## Changelog

### 1.1.1 — 2026-08-28

**Added**

- Honcho 3.1 scope management with paginated session membership, asynchronous backfill status, and safe add/remove controls.
- Named-scope search, scope-aware context inspection, and peer/workspace chat with mutually exclusive session or scope recall boundaries.
- Workspace-wide chat for cross-peer questions and synthesis.

**Changed**

- Upgraded `@honcho-ai/sdk` to 2.4.0 and migrated scopes, scoped search/context, peer scope recall, and workspace chat from raw routes to the SDK's native APIs.
- Added shared Honcho capability detection so known pre-3.1 servers never receive scope or workspace-chat requests; upgrade, permission, and unknown-version states now preserve all established workflows with explicit guidance.

**Compatibility**

- Scope management, named-scope recall, and workspace-wide chat require Honcho 3.1.0+; established browsing, peer chat, search, and unscoped context workflows remain available on older servers.
- Creating scopes or changing their session membership requires a workspace- or admin-level key and the dashboard's write-actions toggle.

**Known limitation**

- Honcho does not currently expose an API for deleting an entire scope. The dashboard can create scopes and add or remove all member sessions, but an obsolete empty scope cannot yet be removed.

### 1.1.0 — 2026-08-25

**Added**

- Honcho-native hybrid message search across workspace, session, and peer scopes, including relevance / chronological ordering plus UTC date and metadata filters.
- Session-scoped PDF, JSON, text, and code-file upload with peer attribution and optional message metadata.
- A fail-closed Playwright capture workflow and refreshed repository screenshots built entirely from synthetic fixtures.

**Changed**

- Upgraded `@honcho-ai/sdk` to 2.3 and aligned the raw conclusion-query adapter with the current Honcho v3 request and response shapes.
- Session, message, chat, and context pickers request newest-first data. Search keeps Honcho's native hybrid ranking for relevance and applies stable chronological ordering within the returned result window for newest / oldest.
- The header search field and `Cmd/Ctrl+K` shortcut now open the dedicated native Search screen.

**Fixed**

- Loaded every page from Honcho's paginated session list so search, filtering, and sorting are no longer limited to the first 100 sessions ([#9](https://github.com/outpoints/honcho-dashboard/issues/9)).
- Suppressed placeholder values such as `unknown` so the page header never renders `vunknown` when an instance omits its OpenAPI version.
- Preserved the selected session when **VIEW_MESSAGES** navigates from Sessions to Messages.
- Made the 52-week activity heatmap render exactly 364 UTC days ending on the current UTC day, eliminating future-looking empty cells.
- Stopped the Honcho proxy from forwarding undefined, null, or empty query values and prevented negative PostgreSQL row estimates ([#8](https://github.com/outpoints/honcho-dashboard/pull/8)).

### 1.0.0 — 2026-06-05

First stable release — a self-hosted operator dashboard wired end-to-end to a
live Honcho `v3` instance (no more mock data).

**Added**

- **Live Honcho v3 integration** across workspaces, peers, sessions, messages,
  conclusions, context, and memory-augmented chat — via the official
  [`@honcho-ai/sdk`](https://www.npmjs.com/package/@honcho-ai/sdk), a thin raw
  client for endpoints the SDK doesn't cover, and Postgres *operator
  modules* (read-only unless writes are enabled) for metrics the REST API doesn't expose.
- **Fleet** — cross-workspace queue monitor as the default landing page.
- **Reasoning** — deriver-queue view with expandable tasks, retry, parsed
  payloads, and status-tile filtering, backed by direct `queue` table queries.
- **Light / dark theme toggle** — "Memory Console" (dark) and "Paper Terminal"
  (light), with the dark palette matched to [honcho.dev](https://honcho.dev).
- **Operator surfaces** — Overview throughput + heatmap, Instance stats,
  Diagnostics, and workspace / peer / config editor modals.
- Reactive browser tab title, portal-anchored dropdowns, and a binding design
  guide for the visual system.
- **Deployment** — Docker Compose stack and a GHCR multi-arch release workflow
  triggered on `vX.Y.Z` tags.

**Fixed**

- The header version badge now reads the real Honcho version from the connected
  instance (`/openapi.json` → `info.version`) instead of a hardcoded value
  ([#4](https://github.com/outpoints/honcho-dashboard/issues/4)).

### 0.1.0

- Initial scaffold — the polished UI shell with mock data.

## Credits

- **Design inspiration** — the dashboard's initial visual direction was
  inspired by **nodaylight's** Honcho dashboard demo at
  <https://honcho-dashboard-gamma.vercel.app/>. This repository is an
  independent implementation that has since expanded with its own architecture,
  operator tooling, and feature set.
- **[`@honcho-ai/sdk`](https://www.npmjs.com/package/@honcho-ai/sdk)** — the
  official TypeScript SDK from the Honcho team powers every native data flow
  in this dashboard (workspaces, peers, sessions, scopes, messages, contexts,
  chat, queue, search, and dream scheduling). The thin raw client at
  `site/src/lib/honcho/client.ts` is only used for endpoints the SDK doesn't
  cover (health, `/openapi.json`, workspace create/list/delete, workspace-wide
  conclusions, webhooks, and the side-effect-free compatibility probe) or
  cannot safely route through the selected-instance proxy (multipart session
  uploads in SDK 2.5).
- **[Honcho](https://honcho.dev)** — the self-hosted memory server this is
  a dashboard for.

## License

GPL-3.0
