import assert from "node:assert/strict";
import test from "node:test";
import { HONCHO_37_FEATURES, honcho37Capability, subscribableWebhookEvents } from "../src/lib/honcho/capabilities.ts";
import { honcho } from "../src/lib/honcho/client.ts";
import {
  DREAM_PAGE_SIZE,
  dreamDateFilter,
  dreamDateProblem,
  dreamsHash,
  listDreamRuns,
  readDreamsHash,
} from "../src/lib/honcho/dreams.ts";
import { describeSearchError } from "../src/lib/honcho/searchFilters.ts";
import { SDK_PROFILES, getSdk, invalidateSdk } from "../src/lib/honcho/sdk.ts";
import { choiceOf, choiceProblem, describeChoice, existingEndpoint, webhookBody } from "../src/lib/honcho/webhookEvents.ts";
import {
  DEFAULT_IMPORT_OPTIONS,
  SNAPSHOT_FORMAT,
  parseWorkspaceSnapshot,
  planImport,
  runImport,
  sessionJoinTime,
  sessionPeersBody,
} from "../src/lib/honcho/workspaceTransfer.ts";
import {
  expectedHeadIndex,
  revisionProbe,
  schemaProbes,
} from "../src/lib/operator/schemaHealth.ts";

// --- OpenAPI evidence -------------------------------------------------------
// Shapes and descriptions from plastic-labs/honcho docs/v3/openapi.json at
// v3.6.2 and v3.7.0 (3.6.2 changes no API from 3.6.1). `auto` and
// `IngestStatus` are there because 3.7.0 publishes them; the dashboard leaves
// those experimental features alone (see honcho38.test.mjs).
const PRUNED_362 = "When retention first deleted some of this run's changes. Past the retention window a run keeps only the created conclusions that still exist; `removed` and `peer_card` are gone. The counts stay as the dream recorded them.";
const PRUNED_370 = "When retention first deleted some of this run's changes. Null unless a retention window (`DREAM_HISTORY_RETENTION_DAYS`, unset by default) pruned the run, which can predate the current setting. Past the window a run keeps only the created conclusions that still exist; `removed` and `peer_card` are gone. The counts stay as the dream recorded them.";
const CARD_PATH = "/v3/workspaces/{workspace_id}/peers/{peer_id}/card";
const CARD_362 = "Set a peer card for a specific peer relationship.\n\nSets the peer card that the observer peer has for the target peer.\nIf no target is specified, sets the observer's own peer card.";
const CARD_370 = `${CARD_362} The cards\ndreams recorded for this pair in Representation History are deleted, so\ntext the new card replaces is no longer readable there.`;
const EVENT_TYPES_370 = {
  anyOf: [{ items: { type: "string", const: "queue.empty" }, type: "array", minItems: 1 }, { type: "null" }],
  title: "Event Types",
};

const openapi362 = {
  info: { version: "3.6.2" },
  paths: { [CARD_PATH]: { put: { description: CARD_362 } } },
  components: { schemas: {
    DreamRun: { properties: { id: {}, pruned_at: { description: PRUNED_362 } } },
    DreamRunDetail: { properties: { id: {} } },
    DreamRunList: { properties: { observer_id: {}, observed_id: {} } },
    WebhookEndpoint: { properties: { id: {}, url: {} } },
    WebhookEndpointCreate: { properties: { url: {} } },
    Workspace: { properties: { id: {} } },
    WorkspaceCreate: { properties: { name: {} } },
    SessionPeerConfig: { properties: { observe_me: {}, observe_others: {} } },
  } },
};
const openapi370 = {
  info: { version: "3.7.0" },
  paths: { [CARD_PATH]: { put: { description: CARD_370 } } },
  components: { schemas: {
    ...openapi362.components.schemas,
    DreamRun: { properties: { id: {}, pruned_at: { description: PRUNED_370 } } },
    DreamRunList: { properties: { observer_id: {}, observed_id: {}, filters: {} } },
    WebhookEndpoint: { properties: { id: {}, url: {}, event_types: {} } },
    WebhookEndpointCreate: { properties: { url: {}, event_types: EVENT_TYPES_370 } },
    Workspace: { properties: { id: {}, auto: {} } },
    WorkspaceCreate: { properties: { name: {}, auto: {} } },
    SessionPeerConfigInput: { properties: { observe_me: {}, observe_others: {}, joined_at: {} } },
    IngestStatus: { properties: { records: {}, deferred_tokens: {} } },
  } },
};
// A build from main between the tags: webhook event types landed, nothing else.
const mainBuild = {
  info: { version: "3.6.1" },
  paths: openapi362.paths,
  components: { schemas: {
    ...openapi362.components.schemas,
    WebhookEndpoint: openapi370.components.schemas.WebhookEndpoint,
    WebhookEndpointCreate: openapi370.components.schemas.WebhookEndpointCreate,
  } },
};

test("3.7 features come from the schema first and fail closed without evidence", () => {
  for (const feature of Object.keys(HONCHO_37_FEATURES)) {
    assert.equal(honcho37Capability(openapi370, "3.7.0", feature), "available", feature);
    assert.equal(honcho37Capability(openapi362, "3.6.2", feature), "unsupported", feature);
    assert.equal(honcho37Capability(undefined, undefined, feature), "unknown", feature);
    assert.equal(honcho37Capability({}, "3.7.0", feature), "available", feature);
    assert.equal(honcho37Capability({}, "3.7.0-rc.1", feature), "unsupported", feature);
  }
  // The partial main build carries exactly one of them.
  const partial = Object.keys(HONCHO_37_FEATURES).filter((feature) => honcho37Capability(mainBuild, "3.6.1", feature) === "available");
  assert.deepEqual(partial, ["webhookEventTypes"]);
});

test("subscribable webhook event types are read from the schema", () => {
  assert.deepEqual(subscribableWebhookEvents(openapi370), ["queue.empty"]);
  const later = { components: { schemas: { WebhookEndpointCreate: { properties: { event_types: {
    anyOf: [{ type: "array", items: { type: "string", enum: ["queue.empty", "dream.completed"] } }, { type: "null" }],
  } } } } } };
  assert.deepEqual(subscribableWebhookEvents(later), ["queue.empty", "dream.completed"]);
  // No list in the schema: 3.7.0's.
  assert.deepEqual(subscribableWebhookEvents({}), ["queue.empty"]);
  assert.deepEqual(subscribableWebhookEvents(undefined), ["queue.empty"]);
});

// --- Webhook event types (#1581) --------------------------------------------
test("webhook bodies send the choice on 3.7 and only the URL before it", () => {
  const all = choiceOf(null);
  const some = choiceOf(["queue.empty"]);
  assert.deepEqual(all, { all: true, types: [] });
  assert.deepEqual(choiceOf(undefined), all, "absent before 3.7 means every type");
  assert.deepEqual(some, { all: false, types: ["queue.empty"] });
  // null re-registers an existing URL as every type; omitting the field would keep its list.
  assert.deepEqual(webhookBody("https://hooks.test/a", all, true), { url: "https://hooks.test/a", event_types: null });
  assert.deepEqual(webhookBody("https://hooks.test/a", { all: false, types: ["queue.empty", "queue.empty"] }, true), {
    url: "https://hooks.test/a",
    event_types: ["queue.empty"],
  });
  assert.deepEqual(webhookBody("https://hooks.test/a", some, false), { url: "https://hooks.test/a" });
  assert.equal(choiceProblem({ all: false, types: [] }), "Pick at least one event type, or ALL_EVENTS.");
  assert.equal(choiceProblem(some), null);
  assert.equal(describeChoice(all), "all events");
  assert.equal(describeChoice(some), "queue.empty");
  const endpoints = [{ id: "e1", url: "https://hooks.test/a" }];
  assert.equal(existingEndpoint(endpoints, " https://hooks.test/a ")?.id, "e1");
  assert.equal(existingEndpoint(endpoints, "https://hooks.test/b"), undefined);
});

test("the raw client registers webhooks with the 3.7 fields", async (t) => {
  const opts = { baseUrl: "http://honcho.test:8000", token: "synthetic-test-token" };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    calls.push({ path: new URL(String(url), "http://localhost").pathname, method: init.method, body: JSON.parse(init.body), headers: new Headers(init.headers) });
    return new Response(JSON.stringify({ id: "x", url: "u", created_at: "2026-12-01T00:00:00Z" }), { status: 200, headers: { "content-type": "application/json" } });
  });
  await honcho.webhooks.create(opts, "ws", webhookBody("https://hooks.test/a", choiceOf(["queue.empty"]), true));
  await honcho.workspaces.create(opts, { id: "plain" });
  assert.deepEqual(calls.map((call) => [call.method, call.path]), [["POST", "/api/honcho/v3/workspaces/ws/webhooks"], ["POST", "/api/honcho/v3/workspaces"]]);
  assert.deepEqual(calls[0].body, { url: "https://hooks.test/a", event_types: ["queue.empty"] });
  assert.deepEqual(calls[1].body, { id: "plain" }, "a new workspace is never made auto");
  assert.ok(calls.every(({ headers }) => headers.get("X-Honcho-Base-Url") === opts.baseUrl && headers.get("X-Honcho-Token") === opts.token));
});

// --- Dream list filters (#1604) and retention (#1590) -------------------------
test("dream day filters live in the hash and become a started_at range on 3.7", () => {
  const filters = readDreamsHash("#/dreams?observed=alice&from=2026-11-01&to=2026-11-30");
  assert.deepEqual(filters, { observed: "alice", observer: null, from: "2026-11-01", to: "2026-11-30" });
  assert.equal(dreamsHash(filters), "#/dreams?observed=alice&from=2026-11-01&to=2026-11-30");
  // Invalid days are dropped rather than sent.
  assert.deepEqual(readDreamsHash("#/dreams?from=2026-02-30&to=soon"), { observed: null, observer: null });
  assert.deepEqual(dreamDateFilter(filters, "available"), {
    started_at: { gte: "2026-11-01T00:00:00.000Z", lte: "2026-11-30T23:59:59.999Z" },
  });
  assert.deepEqual(dreamDateFilter({ from: "2026-11-01" }, "available"), { started_at: { gte: "2026-11-01T00:00:00.000Z" } });
  assert.equal(dreamDateFilter(filters, "unsupported"), null, "an older server would reject the field");
  assert.equal(dreamDateFilter(filters, "unknown"), null);
  assert.equal(dreamDateFilter({}, "available"), null);
  const reversed = { from: "2026-12-01", to: "2026-11-01" };
  assert.match(dreamDateProblem(reversed), /FROM day is after the TO day/);
  assert.equal(dreamDateFilter(reversed, "available"), null);
});

test("the dream list sends filters only when the server applies them", async () => {
  const calls = [];
  const sdk = { dreams: async (options) => { calls.push(options); return { items: [], total: 0, page: 1, pages: 0 }; } };
  const filters = { observed: "alice", observer: null, from: "2026-11-01", to: null };
  await listDreamRuns(sdk, filters, 1, "available", "available");
  await listDreamRuns(sdk, filters, 1, "available", "unsupported");
  await listDreamRuns(sdk, filters, 1, "available");
  assert.deepEqual(calls[0], { observed: "alice", filters: { started_at: { gte: "2026-11-01T00:00:00.000Z" } }, page: 1, size: DREAM_PAGE_SIZE });
  assert.deepEqual(calls[1], { observed: "alice", page: 1, size: DREAM_PAGE_SIZE });
  assert.deepEqual(calls[2], calls[1]);
});

test("the SDK sends the dream filters in the list body", async (t) => {
  invalidateSdk();
  t.after(invalidateSdk);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const parsed = new URL(String(url), "http://localhost");
    calls.push({ path: parsed.pathname, body: init.body ? JSON.parse(init.body) : undefined, headers: new Headers(init.headers) });
    const reply = (value) => new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });
    if (parsed.pathname === "/v3/workspaces") return reply({ id: "ws", metadata: {}, configuration: {}, created_at: "2026-11-01T00:00:00Z", auto: false });
    if (parsed.pathname === "/v3/workspaces/ws/dreams/list") return reply({ items: [], total: 0, page: 1, size: 20, pages: 0 });
    throw new Error(`Unexpected request: ${parsed.pathname}`);
  });
  const sdk = getSdk({ baseUrl: "http://honcho.test:8000" }, "ws");
  await listDreamRuns(sdk, { observed: null, observer: "bob", from: "2026-11-01", to: "2026-11-02" }, 1, "available", "available");
  const list = calls.find((call) => call.path.endsWith("/dreams/list"));
  assert.deepEqual(list.body, {
    observer_id: "bob",
    filters: { started_at: { gte: "2026-11-01T00:00:00.000Z", lte: "2026-11-02T23:59:59.999Z" } },
  });
  assert.ok(calls.every(({ headers }) => headers.get("X-Honcho-Host")?.startsWith("honcho-typescript/2.11.0")));
});

// --- Session join times (#1613) -----------------------------------------------
const NOW = new Date("2026-12-01T12:00:00Z");

test("a copied session's members join at the session's start", () => {
  assert.equal(
    sessionJoinTime({ created_at: "2026-03-02T10:00:00Z", messages: [{ created_at: "2026-03-01T09:00:00+00:00" }, { created_at: "2026-03-05T00:00:00Z" }] }, NOW),
    "2026-03-01T09:00:00.000Z",
    "a message imported with an earlier date than its session still counts",
  );
  // Honcho reads a timestamp without a zone as UTC, whatever this machine's zone is.
  assert.equal(sessionJoinTime({ created_at: "2026-03-02T10:00:00" }, NOW), "2026-03-02T10:00:00.000Z");
  assert.equal(sessionJoinTime({ created_at: "2026-03-02T10:00:00+02:00" }, NOW), "2026-03-02T08:00:00.000Z");
  assert.equal(sessionJoinTime({ created_at: "x", messages: [{ created_at: undefined }] }, NOW), null, "Hombre exports can carry no usable time");
  assert.equal(sessionJoinTime({ created_at: "2026-12-02T00:00:00Z" }, NOW), null, "Honcho rejects a join in the future");
  assert.equal(sessionJoinTime({ messages: null }, NOW), null);
});

const snapshot = () => parseWorkspaceSnapshot({
  format: SNAPSHOT_FORMAT,
  version: 1,
  exported_at: "2026-11-30T00:00:00Z",
  source: { honcho_version: "3.6.2" },
  workspace: { id: "source", metadata: {}, configuration: {} },
  peers: [{ id: "alice", metadata: {}, configuration: {} }, { id: "bot", metadata: {}, configuration: { observe_me: false } }],
  sessions: [{
    id: "s1", metadata: {}, configuration: {}, is_active: true, created_at: "2026-02-01T00:00:00Z",
    peers: [{ id: "alice", config: { observe_me: true, observe_others: false } }],
    // bot wrote a message but has left the session, so the export lists only alice.
    messages: [
      { peer_id: "bot", content: "hello", metadata: {}, created_at: "2026-01-31T23:00:00Z" },
      { peer_id: "alice", content: "hi", metadata: {}, created_at: "2026-02-01T00:01:00Z" },
    ],
  }],
  conclusions: null,
  scopes: null,
});
const emptyTarget = { exists: true, peers: new Set(["alice", "bot"]), sessions: new Set(), scopes: null };

test("planning sets join times only for a 3.7 target, and says so when it cannot", () => {
  const plan = planImport(snapshot(), "copy", emptyTarget, DEFAULT_IMPORT_OPTIONS, { sessionJoinedAt: true, now: NOW });
  assert.equal(plan.sessions[0].joinedAt, "2026-01-31T23:00:00.000Z");
  assert.equal(plan.warnings.some((w) => /joined/.test(w)), false);
  const older = planImport(snapshot(), "copy", emptyTarget, DEFAULT_IMPORT_OPTIONS, { sessionJoinedAt: false, now: NOW });
  assert.equal(older.sessions[0].joinedAt, null);
  assert.ok(older.warnings.some((w) => /Setting when members joined needs Honcho 3\.7\+/.test(w)));
  // Callers that do not pass the feature (older tests, other tools) plan exactly as before.
  const legacy = planImport(snapshot(), "copy", emptyTarget, DEFAULT_IMPORT_OPTIONS);
  assert.equal(legacy.sessions[0].joinedAt, null);
  assert.equal(legacy.warnings.some((w) => /joined/.test(w)), false);
  // Without messages there is nothing to hide, and no warning.
  const bare = planImport(snapshot(), "copy", emptyTarget, { ...DEFAULT_IMPORT_OPTIONS, messages: false }, { sessionJoinedAt: false });
  assert.equal(bare.warnings.some((w) => /joined/.test(w)), false);
});

test("the session body gives members and message authors the join time", () => {
  const plan = planImport(snapshot(), "copy", emptyTarget, DEFAULT_IMPORT_OPTIONS, { sessionJoinedAt: true, now: NOW });
  assert.deepEqual(sessionPeersBody(plan.sessions[0]), {
    alice: { observe_me: true, observe_others: false, joined_at: "2026-01-31T23:00:00.000Z" },
    bot: { joined_at: "2026-01-31T23:00:00.000Z" },
  });
  const older = planImport(snapshot(), "copy", emptyTarget, DEFAULT_IMPORT_OPTIONS, { sessionJoinedAt: false });
  assert.deepEqual(sessionPeersBody(older.sessions[0]), { alice: { observe_me: true, observe_others: false } }, "pre-3.7 bodies are unchanged");
  // A peer named like an Object.prototype key is still added.
  assert.deepEqual(Object.keys(sessionPeersBody({ peers: [], messages: [{ peer_id: "constructor" }], joinedAt: "2026-01-01T00:00:00.000Z" })), ["constructor"]);
});

test("runImport creates the session with join times before writing its messages", async () => {
  const plan = planImport(snapshot(), "copy", emptyTarget, DEFAULT_IMPORT_OPTIONS, { sessionJoinedAt: true, now: NOW });
  const calls = [];
  const target = {
    createWorkspace: async () => { calls.push(["workspace"]); },
    createPeer: async () => { calls.push(["peer"]); },
    createSession: async (body) => { calls.push(["session", body]); },
    addMessages: async (sessionId, messages) => { calls.push(["messages", sessionId, messages]); return messages.length; },
    createConclusions: async () => 0,
  };
  const result = await runImport(plan, target);
  assert.equal(result.stopped, null);
  assert.deepEqual(calls.map((call) => call[0]), ["session", "messages"]);
  assert.equal(calls[0][1].peers.bot.joined_at, "2026-01-31T23:00:00.000Z");
  assert.deepEqual(calls[1][2].map((m) => m.created_at), ["2026-01-31T23:00:00Z", "2026-02-01T00:01:00Z"], "message timestamps are kept");
});

// --- Search time budget (DB_SEARCH_STATEMENT_TIMEOUT_MS, #1637) ------------
test("a search that runs out of time says what to do", () => {
  const plain = (error) => error.message;
  assert.match(describeSearchError({ status: 504, message: "HTTP 504: Search timed out" }, plain), /DB_SEARCH_STATEMENT_TIMEOUT_MS, 60 seconds by default/);
  assert.match(describeSearchError(Object.assign(new Error("Request timed out after 70000ms"), { name: "TimeoutError", status: 0 }), plain), /stopped waiting/);
  assert.equal(describeSearchError({ status: 500, message: "HTTP 500: boom" }, plain), "HTTP 500: boom");
  assert.equal(describeSearchError(new Error("network"), plain), "network");
});

test("searches use a client that never retries and outlasts Honcho's 60 second budget", async (t) => {
  invalidateSdk();
  t.after(invalidateSdk);
  const opts = { baseUrl: "http://honcho.test:8000" };
  assert.deepEqual(SDK_PROFILES.search, { maxRetries: 0, timeout: 70_000 });
  assert.notEqual(getSdk(opts, "ws", "search"), getSdk(opts, "ws"), "a separate client");
  assert.equal(getSdk(opts, "ws", "search"), getSdk(opts, "ws", "search"), "cached");
  let searches = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    const path = new URL(String(url), "http://localhost").pathname;
    if (path === "/v3/workspaces") return new Response(JSON.stringify({ id: "ws" }), { status: 200, headers: { "content-type": "application/json" } });
    searches++;
    return new Response(JSON.stringify({ detail: "Search timed out" }), { status: 504, headers: { "content-type": "application/json" } });
  });
  await assert.rejects(getSdk(opts, "ws", "search").search("deploy window"), (error) => error.status === 504);
  assert.equal(searches, 1, "a 504 is not sent again");
});

// --- Diagnostics ------------------------------------------------------------
const facts = (overrides = {}) => ({
  revision: "7dbf160eb7c9",
  invalidIndexes: [],
  presentQueueIndexes: [
    "ix_queue_pending_observers", "ix_queue_pending_observed", "ix_queue_pending_observer",
    "ix_queue_pending_scope_peer", "ix_queue_pending_session_name",
  ],
  btreeGin: true,
  pgTrgm: true,
  presentMessageSearchIndexes: ["ix_messages_tenant_content_fts", "ix_messages_tenant_content_trgm"],
  tenantIdColumn: true,
  queueBatchTable: true,
  queueBatchTriggers: ["trg_queue_item_batches_insert", "trg_queue_item_batches_update", "trg_queue_item_batches_delete"],
  tenantCount: 1,
  rowSecurityHidesRows: false,
  ...overrides,
});

test("Diagnostics knows the 3.7 schema head and its rollback floor", () => {
  assert.equal(expectedHeadIndex("3.6.2"), 6);
  assert.equal(expectedHeadIndex("3.7.0"), 7);
  assert.equal(expectedHeadIndex("3.7.3"), 7);
  assert.equal(expectedHeadIndex("3.8.0"), 8, "mapped in honcho38.test.mjs");
  assert.equal(revisionProbe(facts(), "3.7.0").message, "7dbf160eb7c9 · matches server 3.7.0");
  // 3.6 images are no longer rollback targets: compat.toml raised the floor to 3.7.0.
  const rolledBack = revisionProbe(facts(), "3.6.2");
  assert.equal(rolledBack.status, "warn");
  assert.match(rolledBack.message, /Honcho declares 3\.7\.0 the oldest release that runs against it\. Server 3\.6\.2 is older: upgrade it to 3\.7\.0 or later\./);
  const pending = revisionProbe(facts({ revision: "4f9c2a7e8d31" }), "3.7.0");
  assert.equal(pending.status, "warn");
  assert.match(pending.message, /3\.6\.0–3\.6\.2 schema; server 3\.7\.0 expects 7dbf160eb7c9/);
  // The first 3.7 migration alone: a main build on 3.6, or a 3.7 upgrade that stopped.
  assert.equal(revisionProbe(facts({ revision: "0e32bf9d5a22" }), "3.6.1").status, "ok");
  const stopped = revisionProbe(facts({ revision: "0e32bf9d5a22" }), "3.7.0");
  assert.equal(stopped.status, "warn");
  assert.match(stopped.message, /expects 7dbf160eb7c9\. The upgrade stopped part-way/);
});

test("Diagnostics runs no check on the experimental ingest tables", () => {
  assert.deepEqual(schemaProbes(facts(), "3.7.0").map((probe) => probe.id), [
    "db.schema_revision", "db.invalid_indexes", "db.queue_pending_indexes", "db.queue_item_batches",
    "db.message_search_indexes", "db.tenancy",
  ]);
});
