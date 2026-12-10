import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import {
  HONCHO_35_FEATURES,
  HONCHO_36_FEATURES,
  HONCHO_37_FEATURES,
  HONCHO_38_FEATURES,
  honcho38Capability,
  subscribableWebhookEvents,
} from "../src/lib/honcho/capabilities.ts";
import { honcho } from "../src/lib/honcho/client.ts";
import { listDreamRuns } from "../src/lib/honcho/dreams.ts";
import {
  formatListTotal,
  formatPageCount,
  readTotalKind,
  totalIsExact,
  totalIsLowerBound,
} from "../src/lib/honcho/listTotals.ts";
import { getDerived } from "../src/lib/honcho/provenance.ts";
import { getSdk, invalidateSdk } from "../src/lib/honcho/sdk.ts";
import { buildWorkspaceConfiguration, seedWorkspaceConfigForm, workspaceConfigBody } from "../src/lib/honcho/workspaceConfig.ts";
import { expectedHeadIndex, revisionProbe } from "../src/lib/operator/schemaHealth.ts";

// --- OpenAPI evidence -------------------------------------------------------
// From plastic-labs/honcho docs/v3/openapi.json at v3.7.0 and v3.8.0: 3.8.0
// adds `total_kind` and `next_cursor` to every offset page (#1619).
const TOTAL_KIND_380 = {
  type: "string",
  enum: ["exact", "estimate", "at_least", "at_most"],
  title: "Total Kind",
  default: "exact",
};
const page370 = { properties: { items: {}, total: {}, page: {}, size: {}, pages: {} } };
const page380 = { properties: { ...page370.properties, total_kind: TOTAL_KIND_380, next_cursor: {} } };
const openapi370 = {
  info: { version: "3.7.0" },
  components: { schemas: {
    Page_Conclusion_: page370,
    WebhookEndpointCreate: { properties: { url: {}, event_types: { anyOf: [{ type: "array", minItems: 1, items: { type: "string", const: "queue.empty" } }, { type: "null" }] } } },
  } },
};
const openapi380 = {
  info: { version: "3.8.0" },
  components: { schemas: { ...openapi370.components.schemas, Page_Conclusion_: page380 } },
};

test("3.8 list total kinds come from the schema first and fail closed without evidence", () => {
  assert.deepEqual(Object.keys(HONCHO_38_FEATURES), ["listTotalKinds"]);
  assert.equal(honcho38Capability(openapi380, "3.8.0", "listTotalKinds"), "available");
  assert.equal(honcho38Capability(openapi370, "3.7.0", "listTotalKinds"), "unsupported");
  // A build from main reports the last tag but already publishes the field.
  assert.equal(honcho38Capability({ ...openapi380, info: { version: "3.7.0" } }, "3.7.0", "listTotalKinds"), "available");
  assert.equal(honcho38Capability(undefined, undefined, "listTotalKinds"), "unknown");
  assert.equal(honcho38Capability({}, "3.8.0-rc.1", "listTotalKinds"), "unsupported");
  // 3.8 adds no webhook event type.
  assert.deepEqual(subscribableWebhookEvents(openapi380), ["queue.empty"]);
});

// --- Experimental features stay out (Plastic Labs, 3.8.0 release) ----------
async function sourceFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...(await sourceFiles(path)));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(path);
  }
  return out;
}

test("the dashboard has no capability, call or control for Honcho's experimental features", async () => {
  const features = [HONCHO_35_FEATURES, HONCHO_36_FEATURES, HONCHO_37_FEATURES, HONCHO_38_FEATURES].flatMap((map) => Object.keys(map));
  assert.deepEqual(features.filter((name) => /ingest|auto|graph|experimental|organizer/i.test(name)), []);
  // Ingest and auto workspaces (3.7), the conclusion graph and the feature list (3.8).
  const forbidden = [
    /\/ingest\b/,
    /\/graph\b/,
    /\/v3\/experimental\b/,
    /\bexperimentalFeatures\b/,
    /\bingest(Status|People|Sessions|Link|Unlink|Reset|Derive|Suggestions|Decisions|SyncStates?)\b/,
    /\bauto:\s*true\b/,
  ];
  const offenders = [];
  for (const file of await sourceFiles(new URL("../src", import.meta.url).pathname)) {
    const text = await readFile(file, "utf8");
    for (const pattern of forbidden) if (pattern.test(text)) offenders.push(`${file.split("/src/")[1]}: ${pattern}`);
  }
  assert.deepEqual(offenders, []);
});

// --- List total kinds (#1619) ---------------------------------------------------
test("a page's total kind decides how its total reads", () => {
  assert.equal(readTotalKind("estimate"), "estimate");
  assert.equal(readTotalKind("approximate"), undefined);
  assert.equal(readTotalKind(undefined), undefined);

  assert.equal(formatListTotal(950_040, true, "exact"), "950,040");
  assert.equal(formatListTotal(950_040, true, "estimate"), "≈950,000");
  assert.equal(formatListTotal(123_456, true, "estimate"), "≈123,000");
  assert.equal(formatListTotal(100_001, true, "at_least"), "100,000+", "the limit plus one reads as more than the limit");
  // A stale cached count raised just past the page: a lower bound below the limit.
  assert.equal(formatListTotal(151, true, "at_least"), "151+");
  assert.equal(formatListTotal(40, true, "at_most"), "≤40");
  // Without a kind, the 3.6 rule.
  assert.equal(formatListTotal(100_001, true), "100,000+");
  assert.equal(formatListTotal(151, true), "151");

  assert.equal(totalIsLowerBound(151, true, "at_least"), true);
  assert.equal(totalIsLowerBound(950_040, true, "estimate"), false);
  assert.equal(totalIsLowerBound(100_001, true, "exact"), false, "a larger configured limit can count exactly");
  assert.equal(totalIsExact(42, true, "exact"), true);
  assert.equal(totalIsExact(950_040, true, "estimate"), false);
  assert.equal(totalIsExact(40, true, "at_most"), false);
  assert.equal(totalIsExact(42, true), true);
  assert.equal(totalIsExact(100_001, true), false);

  assert.equal(formatPageCount(3, 8, 151, true, "at_least"), "8+");
  assert.equal(formatPageCount(8, 8, 151, true, "at_least"), "8", "the last page is exact");
  assert.equal(formatPageCount(1, 47_502, 950_040, true, "estimate"), "≈47,502");
  assert.equal(formatPageCount(3, 8, 151, true, "exact"), "8");
});

test("pages read through the SDK carry the kind, and an older server's is inferred", async (t) => {
  invalidateSdk();
  t.after(invalidateSdk);
  const answers = [
    { items: [], total: 950_040, page: 1, size: 25, pages: 38_002, total_kind: "estimate", next_cursor: "c1" },
    { items: [], total: 100_001, page: 1, size: 25, pages: 4001 },
    { items: [], total: 42, page: 1, size: 25, pages: 2 },
  ];
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const path = new URL(String(url), "http://localhost").pathname;
    calls.push({ path, headers: new Headers(init.headers) });
    const reply = (value) => new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });
    if (path === "/v3/workspaces") return reply({ id: "ws", metadata: {}, configuration: {}, created_at: "2026-12-01T00:00:00Z" });
    if (path === "/v3/workspaces/ws/conclusions/list" || path === "/v3/workspaces/ws/dreams/list") return reply(answers.shift());
    throw new Error(`Unexpected request: ${path}`);
  });
  const sdk = getSdk({ baseUrl: "http://honcho.test:8000" }, "ws");
  assert.equal((await getDerived(sdk, "c-1", 1, "available")).total_kind, "estimate");
  assert.equal((await getDerived(sdk, "c-1", 1, "available")).total_kind, "at_least", "a pre-3.8 total past 100,000");
  const dreams = await listDreamRuns(sdk, { observed: null, observer: null, from: null, to: null }, 1, "available");
  assert.equal(dreams.total_kind, "exact");
  assert.ok(calls.every(({ headers }) => headers.get("X-Honcho-Host")?.startsWith("honcho-typescript/2.11.0")));
});

test("raw list pages pass total_kind through unchanged", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(
    JSON.stringify({ items: [], total: 151, page: 3, size: 50, pages: 4, total_kind: "at_least", next_cursor: "c3" }),
    { status: 200, headers: { "content-type": "application/json" } },
  ));
  const page = await honcho.conclusions.list({ baseUrl: "http://honcho.test:8000" }, "ws", { page: 3, size: 50 });
  assert.equal(page.total_kind, "at_least");
});

// --- Workspace configuration: the organizer section (experimental) -------------
test("a workspace save keeps the experimental organizer section it does not show", () => {
  const stored = {
    reasoning: { enabled: true },
    organizer: { model_enabled: false, apply: false },
  };
  const opts = { customInstructions: true, replaces: true };
  const body = workspaceConfigBody(stored, buildWorkspaceConfiguration(stored, seedWorkspaceConfigForm(stored), opts), opts);
  assert.deepEqual(body.organizer, { model_enabled: false, apply: false });
  const edited = workspaceConfigBody(stored, buildWorkspaceConfiguration(stored, { ...seedWorkspaceConfigForm(stored), reasoning: false }, opts), opts);
  assert.deepEqual(edited.organizer, stored.organizer);
  assert.equal(edited.reasoning.enabled, false);
});

// --- Diagnostics --------------------------------------------------------------
const facts = (revision) => ({ revision, invalidIndexes: [], presentQueueIndexes: [], btreeGin: true });

test("Diagnostics knows the 3.8 schema head, its five steps, and that 3.7.0 can roll back to it", () => {
  assert.equal(expectedHeadIndex("3.8.0"), 8);
  assert.equal(expectedHeadIndex("3.9.0"), null);
  assert.equal(revisionProbe(facts("f56e3a1e49e8"), "3.8.0").message, "f56e3a1e49e8 · matches server 3.8.0");
  // compat.toml keeps 3.7.0 as the floor: a rollback to 3.7.0 is supported.
  const rolledBack = revisionProbe(facts("f56e3a1e49e8"), "3.7.0");
  assert.equal(rolledBack.status, "ok");
  assert.equal(rolledBack.message, "f56e3a1e49e8 · Honcho 3.8.0 schema, ahead of server 3.7.0; compatible back to 3.7.0");
  assert.equal(revisionProbe(facts("f56e3a1e49e8"), "3.6.2").status, "warn");
  // 3.8's first five migrations: a main build on 3.7, or an upgrade that stopped.
  for (const step of ["b7c1d9e4a2f6", "b8c2e4f1a9d3", "920fda077c7e", "c4d9e1a7b2f6", "34f66b471abf"]) {
    assert.equal(revisionProbe(facts(step), "3.7.0").message, `${step} · between the Honcho 3.7.0 and 3.8.0 schemas (a build from Honcho's main branch)`);
    const stopped = revisionProbe(facts(step), "3.8.0");
    assert.equal(stopped.status, "warn");
    assert.match(stopped.message, /expects f56e3a1e49e8\. The upgrade stopped part-way/);
  }
  const pending = revisionProbe(facts("7dbf160eb7c9"), "3.8.0");
  assert.equal(pending.status, "warn");
  assert.equal(pending.message, "7dbf160eb7c9 is the Honcho 3.7.0 schema; server 3.8.0 expects f56e3a1e49e8. Run Honcho's migration step.");
});
