// Synthetic browser check for issue #25: a workspace with more than 100 peers.
// Every page that lists peers must read all of them, not the first page of 100.
// Run against a local dashboard server:
// DASHBOARD_TEST_URL=http://127.0.0.1:3108 node scripts/verify-peer-listing-ui.mjs
// Every data request is intercepted; nothing reaches Honcho or the operator DB.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.DASHBOARD_TEST_URL ?? "http://127.0.0.1:3108";
const WS = "synthetic-workspace";
const W = `/v3/workspaces/${WS}`;
const TOTAL = 187;
const NEWEST = "peer-187";
const date = "2026-12-01T00:00:00Z";
const peers = Array.from({ length: TOTAL }, (_, i) => ({
  id: `peer-${String(i + 1).padStart(3, "0")}`,
  workspace_id: WS,
  metadata: {},
  configuration: { observe_me: i % 2 === 0 },
  created_at: date,
}));
const pageOf = (items, page = 1, size = 50, total = items.length) => ({
  items, total, page, size, pages: Math.max(1, Math.ceil(total / size)),
});

const browser = await chromium.launch({ headless: true });
const errors = [];
const unexpected = [];
let passed = 0;

const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
await context.addInitScript((ws) => {
  // about:blank (used between routes) has no storage.
  if (location.protocol === "about:" || localStorage.getItem("honcho-dashboard:instances")) return;
  localStorage.setItem("honcho-dashboard:instances", JSON.stringify([
    { id: "synthetic", name: "Synthetic fixture", baseUrl: "http://synthetic.invalid:8000" },
  ]));
  localStorage.setItem("honcho-dashboard:activeId", "synthetic");
  localStorage.setItem("honcho-dashboard:activeWorkspaceId", ws);
}, WS);
// Peer list reads, tagged with the route the check is on.
const peerReads = [];
let current = "";
await context.route("**/*", async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== new URL(base).origin) {
    unexpected.push(url.href);
    return route.abort();
  }
  const path = url.pathname.replace(/^\/api\/honcho/, "");
  if (!path.startsWith("/v3/") && !url.pathname.startsWith("/api/") && !["/health", "/openapi.json", "/deriver/metrics"].includes(path)) {
    return route.continue();
  }
  const reply = (json, status = 200) => route.fulfill({ json, status });
  const page = Number(url.searchParams.get("page") ?? 1);
  const size = Number(url.searchParams.get("size") ?? 50);
  if (path === "/health") return reply({ status: "ok" });
  // The reporter's server: offset pages, no cursor.
  if (path === "/openapi.json") return reply({ info: { version: "3.6.1" } });
  if (path === "/deriver/metrics") return reply({ detail: "No measurement" }, 404);
  if (path === "/v3/workspaces/list") return reply(pageOf([{ id: WS, metadata: {}, configuration: {}, created_at: date }]));
  if (path === "/v3/workspaces" && request.method() === "POST") return reply({ id: WS, metadata: {}, configuration: {}, created_at: date });
  if (url.pathname.startsWith("/api/operator/")) return reply({ available: false, reason: "Synthetic test has no operator DB" });
  if (path === `${W}/peers/list`) {
    peerReads.push({ route: current, page, size });
    return reply(pageOf(peers.slice((page - 1) * size, page * size), page, size, TOTAL));
  }
  if (path === `${W}/sessions/list`) return reply(pageOf([{ id: "session-1", workspace_id: WS, metadata: {}, configuration: {}, is_active: true, created_at: date }], page, size));
  if (path === `${W}/queue/status`) return reply({ total_work_units: 0, completed_work_units: 0, in_progress_work_units: 0, pending_work_units: 0 });
  if (path.startsWith(`${W}/`) && path.endsWith("/list")) return reply(pageOf([], page, size));
  unexpected.push(`${request.method()} ${path}${url.search}`);
  return reply({ detail: "Not in fixture" }, 404);
});
const tab = await context.newPage();
tab.on("pageerror", (error) => errors.push(error.message));
tab.setDefaultTimeout(10000);
const main = () => tab.locator("main");

/**
 * Open a picker and check the newest peer is offered. `{ field }` finds it by its
 * field label, `{ text }` by what the picker currently reads.
 */
async function pickerOffersNewest({ field, text }) {
  const listbox = 'button[aria-haspopup="listbox"]';
  const label = field ?? text;
  const trigger = field
    ? main().locator("div").filter({ has: tab.getByText(field, { exact: true }) }).filter({ has: tab.locator(listbox) }).last().locator(listbox).first()
    : main().locator(listbox).filter({ hasText: text }).first();
  await trigger.click().catch(async (error) => {
    throw new Error(`${error.message}\nRendered: ${await main().innerText()}\nUnexpected: ${JSON.stringify(unexpected)}\nErrors: ${JSON.stringify(errors)}`);
  });
  const newest = tab.getByRole("option", { name: NEWEST, exact: true });
  await newest.waitFor();
  assert.equal(await tab.getByRole("option").filter({ hasText: /^peer-\d{3}$/ }).count(), TOTAL, `${label}: every peer offered`);
  // Shown, not just present: a staggered entrance over 187 rows kept the last one transparent for seconds.
  await newest.scrollIntoViewIfNeeded();
  await tab.waitForFunction((el) => getComputedStyle(el).opacity === "1", await newest.elementHandle(), { timeout: 800 })
    .catch(() => { throw new Error(`${label}: ${NEWEST} still transparent 800ms after it was scrolled into view`); });
  await tab.keyboard.press("Escape");
}

/** The route read the peer list past its first page. */
function readAllPages(route) {
  const reads = peerReads.filter((r) => r.route === route && r.size > 1);
  assert.ok(reads.some((r) => r.page === 2), `${route}: read the second page of peers (${JSON.stringify(reads)})`);
}

/** A fresh document per route, so no page reuses another's cached peer list. */
async function open(route) {
  current = route;
  await tab.goto("about:blank");
  await tab.goto(`${base}/#/${route}`);
}

try {
  // Peers: the count is every peer, and a search finds the newest one.
  await open("peers");
  await main().getByText(`${TOTAL} of ${TOTAL} peers`).waitFor();
  await main().getByRole("textbox", { name: "Search peers by id or uid" }).fill(NEWEST);
  await main().getByText(`1 of ${TOTAL} peers`).waitFor();
  await main().locator("button[aria-controls]").filter({ hasText: NEWEST }).waitFor();
  readAllPages("peers");
  passed++;

  // Pickers that start from a placeholder.
  for (const [route, picker] of [["chat", { field: "PEER" }], ["context", { field: "PEER" }], ["conclusions", { field: "OBSERVER" }], ["messages", { text: "all peers" }]]) {
    await open(route);
    // Chat starts in WORKSPACE mode on 3.1+; its peer picker belongs to PEER mode.
    if (route === "chat") await main().getByText("PEER", { exact: true }).first().click();
    await pickerOffersNewest(picker);
    readAllPages(route);
    passed++;
  }

  // Dreams: the observer filter offers every peer.
  await open("dreams");
  await pickerOffersNewest({ text: "every observer" });
  readAllPages("dreams");
  passed++;

  // Search and Sessions read the whole list too (peer filter, peer types).
  for (const route of ["search", "sessions"]) {
    await open(route);
    await tab.waitForFunction(() => document.querySelector("main") !== null);
    await tab.waitForTimeout(1500);
    readAllPages(route);
    passed++;
  }

  assert.deepEqual(unexpected, [], "Unexpected data requests must never escape interception");
  assert.deepEqual(errors, [], "No browser runtime errors");
  console.log(`PASS: ${passed} peer listing checks with ${TOTAL} peers; no unmocked data requests or runtime errors.`);
} finally {
  await browser.close();
}
