import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { HonchoApiError } from "../src/lib/honcho/types.ts";
import { getSdk, invalidateSdk } from "../src/lib/honcho/sdk.ts";
import { listAllPeers, listAllPeersRaw, PEER_LIST_PAGE_SIZE } from "../src/lib/honcho/peerListing.ts";

// Issue #25: a workspace with 187 peers lost the newest 87 on every page that
// listed peers, because each read one page of 100.
const TOTAL = 187;
const date = "2026-12-01T00:00:00Z";
const peers = Array.from({ length: TOTAL }, (_, i) => ({
  id: `peer-${String(i + 1).padStart(3, "0")}`,
  workspace_id: "ws",
  metadata: {},
  configuration: {},
  created_at: date,
}));
const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const offsetPage = (page, size, extra = {}) => ({
  items: peers.slice((page - 1) * size, page * size),
  total: TOTAL,
  page,
  size,
  pages: Math.ceil(TOTAL / size),
  ...extra,
});

function mockServer(t, answer) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const u = new URL(String(url), "http://localhost");
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path: u.pathname, query: Object.fromEntries(u.searchParams), method: init.method ?? "GET", body });
    if (u.pathname.endsWith("/v3/workspaces") && init.method === "POST") {
      return json({ id: "ws", metadata: {}, configuration: {}, created_at: date });
    }
    if (u.pathname.endsWith("/v3/workspaces/ws/peers/list")) return answer(u.searchParams);
    return json({ detail: `Unexpected ${u.pathname}` }, 500);
  });
  return calls;
}

test("the SDK listing reads every page of peers past the first 100 (offset pages, before 3.8)", async (t) => {
  invalidateSdk();
  t.after(invalidateSdk);
  const calls = mockServer(t, (q) => json(offsetPage(Number(q.get("page") ?? 1), Number(q.get("size")))));
  const result = await listAllPeers(getSdk({ baseUrl: "http://honcho.test:8000" }, "ws"));
  assert.equal(result.length, TOTAL);
  assert.equal(result.at(-1)?.id, "peer-187", "the newest peer is the one a single page lost");
  const lists = calls.filter((c) => c.path.endsWith("/peers/list"));
  assert.deepEqual(lists.map((c) => [c.query.page ?? "1", c.query.size]), [["1", "100"], ["2", "100"]]);
});

test("the SDK listing follows next_cursor on Honcho 3.8+", async (t) => {
  invalidateSdk();
  t.after(invalidateSdk);
  const calls = mockServer(t, (q) => {
    if (q.get("cursor") === "after-100") return json({ items: peers.slice(100), next_page: null });
    return json(offsetPage(1, Number(q.get("size")), { total_kind: "exact", next_cursor: "after-100" }));
  });
  const result = await listAllPeers(getSdk({ baseUrl: "http://honcho.test:8000" }, "ws"));
  assert.equal(result.length, TOTAL);
  assert.deepEqual(new Set(result.map((p) => p.id)).size, TOTAL, "no peer read twice");
  assert.deepEqual(calls.filter((c) => c.path.endsWith("/peers/list")).map((c) => c.query.cursor ?? null), [null, "after-100"]);
});

test("the non-creating listing reads every page and never creates the workspace", async (t) => {
  const calls = mockServer(t, (q) => json(offsetPage(Number(q.get("page")), Number(q.get("size")))));
  const result = await listAllPeersRaw({ baseUrl: "http://honcho.test:8000" }, "ws");
  assert.equal(result.length, TOTAL);
  assert.equal(result.at(-1)?.id, "peer-187");
  assert.deepEqual(calls.map((c) => [c.method, c.path, c.query.page, c.query.size]), [
    ["POST", "/api/honcho/v3/workspaces/ws/peers/list", "1", String(PEER_LIST_PAGE_SIZE)],
    ["POST", "/api/honcho/v3/workspaces/ws/peers/list", "2", String(PEER_LIST_PAGE_SIZE)],
  ]);
});

test("the non-creating listing stops at an empty or final page and passes errors through", async (t) => {
  let answer = () => json({ items: [], total: 0, page: 1, size: 100, pages: 0 });
  const calls = mockServer(t, () => answer());
  assert.deepEqual(await listAllPeersRaw({ baseUrl: "http://honcho.test:8000" }, "ws"), []);
  assert.equal(calls.length, 1);
  answer = () => json({ detail: "Workspace unavailable" }, 404);
  await assert.rejects(listAllPeersRaw({ baseUrl: "http://honcho.test:8000" }, "ws"),
    (error) => error instanceof HonchoApiError && error.status === 404);
  assert.ok(calls.every((c) => c.path.endsWith("/peers/list")), "nothing but list reads");
});

test("no page or picker reads a single page of a workspace's peers or sessions", () => {
  const root = new URL("../src/", import.meta.url).pathname;
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name)) files.push(path);
    }
  };
  walk(root);
  // A one-page read of up to 100 peers or sessions, through the SDK or the raw client.
  const singlePage = /\.(?:peers|sessions)\(\s*\{\s*size:\s*100\b|\.peers\.list\([^)]*\{\s*size:\s*100\s*\}/;
  const offenders = files.filter((path) => singlePage.test(readFileSync(path, "utf8"))).map((path) => path.slice(root.length));
  assert.deepEqual(offenders, []);
});
