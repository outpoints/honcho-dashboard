// Synthetic check of links that name their workspace (`#/messages?ws=…&session=…`).
// Run against a local dashboard server:
// DASHBOARD_TEST_URL=http://127.0.0.1:3010 node scripts/verify-workspace-link-ui.mjs
// All data requests are intercepted. Nothing reaches Honcho or the operator DB.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.DASHBOARD_TEST_URL ?? "http://127.0.0.1:3010";
const browser = await chromium.launch({ headless: true });
const date = "2026-01-01T00:00:00Z";
const workspaceIds = ["ws-a", "ws-b"];
const workspaces = workspaceIds.map((id) => ({ id, metadata: {}, configuration: {}, created_at: date }));
const pageOf = (items) => ({ items, total: items.length, page: 1, size: 100, pages: 1 });
const ACTIVE = "honcho-dashboard:activeWorkspaceId";
const errors = [];
const unexpected = [];
let passed = 0;

async function fixture(viewport) {
  const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
  await context.addInitScript(() => {
    if (localStorage.getItem("honcho-dashboard:instances")) return;
    localStorage.setItem("honcho-dashboard:instances", JSON.stringify([
      { id: "synthetic", name: "Synthetic fixture", baseUrl: "http://synthetic.invalid:8000" },
    ]));
    localStorage.setItem("honcho-dashboard:activeId", "synthetic");
    localStorage.setItem("honcho-dashboard:activeWorkspaceId", "ws-b");
  });
  // What the dashboard asked for: id lookups, get-or-create writes, message reads, and any path under an unknown workspace.
  const seen = { lookups: [], created: [], messageReads: [], stray: [] };
  const state = { failLookup: false };
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== new URL(base).origin) {
      unexpected.push(url.href);
      return route.abort();
    }
    const path = url.pathname.replace(/^\/api\/honcho/, "");
    if (!path.startsWith("/v3/") && !url.pathname.startsWith("/api/") && !["/health", "/openapi.json"].includes(path)) {
      return route.continue();
    }
    const reply = (json, status = 200) => route.fulfill({ json, status });
    if (path === "/health") return reply({ status: "ok" });
    if (path === "/openapi.json") return reply({ info: { version: "3.2.2" } });
    if (path === "/v3/workspaces/list") {
      const id = request.postDataJSON()?.filters?.id;
      if (id === undefined) return reply(pageOf(workspaces));
      seen.lookups.push(id);
      if (state.failLookup) return reply({ detail: "Synthetic outage" }, 500);
      return reply(pageOf(workspaces.filter((ws) => ws.id === id)));
    }
    if (path === "/v3/workspaces" && request.method() === "POST") {
      // The SDK's get-or-create: it must only ever name a workspace that exists.
      const { id } = request.postDataJSON();
      seen.created.push(id);
      return reply(workspaces.find((ws) => ws.id === id) ?? { id, metadata: {}, configuration: {}, created_at: date });
    }
    if (url.pathname === "/api/operator/db") {
      const ws = url.searchParams.get("workspace_id");
      if (url.searchParams.get("view") !== "messages") return reply({ available: false });
      const session = url.searchParams.get("session_id");
      seen.messageReads.push({ ws, session });
      if (url.searchParams.has("after_id") || url.searchParams.has("before_id")) return reply({ available: true, messages: [] });
      return reply({ available: true, messages: [{ id: `message-${ws}`, peer_id: "notes", session_id: session ?? "session-1", workspace_id: ws, content: `Message from ${ws}`, token_count: 4, metadata: {}, created_at: date }] });
    }
    if (url.pathname.startsWith("/api/operator/")) return reply({ available: false });
    const match = path.match(/^\/v3\/workspaces\/([^/]+)(.*)$/);
    if (match) {
      const ws = decodeURIComponent(match[1]);
      const suffix = match[2];
      if (!workspaceIds.includes(ws)) {
        seen.stray.push(`${request.method()} ${path}`);
        return reply({ detail: "Workspace unavailable" }, 404);
      }
      if (suffix === "/queue/status") return reply({ total_work_units: 0, completed_work_units: 0, in_progress_work_units: 0, pending_work_units: 0 });
      if (suffix === "/sessions/list") return reply(pageOf([{ id: "session-1", workspace_id: ws, metadata: {}, configuration: {}, is_active: true, created_at: date }]));
      if (suffix === "/peers/list") return reply(pageOf([{ id: "notes", workspace_id: ws, metadata: {}, configuration: {}, created_at: date }]));
      if (suffix === "/peers/notes/card") return reply({ peer_card: [`Card from ${ws}`] });
      if (suffix === "/peers/notes/search") return reply([]);
      if (suffix.endsWith("/list") || suffix === "/peers/notes/sessions") return reply(pageOf([]));
    }
    unexpected.push(`${request.method()} ${path}`);
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(8000);
  return { context, page, seen, state };
}

const active = (page) => page.evaluate((key) => localStorage.getItem(key), ACTIVE);
const hashOf = (page) => new URL(page.url()).hash;
const follow = (page, hash) => page.evaluate((h) => { window.location.hash = h; }, hash);

/** The link is spent: the workspace is selected, shown, and gone from the address. */
async function assertOpened(page, ws, hash) {
  await page.locator("main").getByText(`Message from ${ws}`, { exact: true }).waitFor().catch(async (error) => {
    throw new Error(`${error.message}\nRendered: ${await page.locator("main").innerText()}\nUnexpected: ${JSON.stringify(unexpected)}\nErrors: ${JSON.stringify(errors)}`);
  });
  assert.equal(hashOf(page), hash);
  assert.equal(await active(page), ws);
  await page.locator("header").getByRole("button", { name: ws, exact: true }).waitFor();
}

try {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const { context, page, seen, state } = await fixture(viewport);

    // A browser that had another workspace selected opens the link's session in the link's workspace.
    await page.goto(`${base}/#/messages?ws=ws-a&session=session-1`);
    await assertOpened(page, "ws-a", "#/messages?session=session-1");
    assert.deepEqual(seen.lookups, ["ws-a"], "One id-filtered list read decides the switch");
    assert.deepEqual(seen.messageReads.filter((r) => r.ws !== "ws-a"), [], "The page must not read the session from the workspace the browser had selected");
    assert.ok(seen.messageReads.some((r) => r.ws === "ws-a" && r.session === "session-1"));
    passed++;

    // The same link followed inside an open dashboard, from another workspace. Back skips the spent link.
    const other = await context.newPage();
    await other.goto(`${base}/#/workspaces`);
    await follow(page, "#/sessions");
    await other.evaluate((key) => localStorage.setItem(key, "ws-b"), ACTIVE);
    await page.waitForFunction((key) => localStorage.getItem(key) === "ws-b", ACTIVE);
    await page.locator("header").getByRole("button", { name: "ws-b", exact: true }).waitFor();
    seen.messageReads.length = 0;
    await follow(page, "#/messages?session=session-1&ws=ws-a&peer=notes");
    await assertOpened(page, "ws-a", "#/messages?session=session-1&peer=notes");
    assert.deepEqual(seen.messageReads.filter((r) => r.ws !== "ws-a"), []);
    await page.goBack();
    await page.waitForURL("**/#/sessions");
    assert.equal(await active(page), "ws-a");
    passed++;

    // A workspace the instance does not list is never selected, read or created.
    await follow(page, "#/messages?ws=ws-typo&session=session-1");
    await page.getByText("The link names workspace ws-typo, which this instance does not have.", { exact: true }).waitFor();
    await page.waitForURL("**/#/messages?session=session-1");
    assert.equal(await active(page), "ws-a");
    await page.locator("main").getByText("Message from ws-a", { exact: true }).waitFor();
    assert.deepEqual(seen.stray, [], "Nothing may be requested under a workspace the instance does not list");
    assert.ok(!seen.created.includes("ws-typo"), "A link must never create the workspace it names");
    passed++;

    // The lookup failing leaves the selection alone and says why.
    state.failLookup = true;
    await follow(page, "#/messages?ws=ws-b&session=session-1");
    await page.getByText(/^Could not look up workspace ws-b from the link: /).waitFor();
    await page.waitForURL("**/#/messages?session=session-1");
    assert.equal(await active(page), "ws-a");
    state.failLookup = false;
    passed++;

    // A link to the workspace already selected needs no lookup.
    const lookups = seen.lookups.length;
    await follow(page, "#/messages?ws=ws-a&session=session-1");
    await page.waitForURL("**/#/messages?session=session-1");
    await page.locator("main").getByText("Message from ws-a", { exact: true }).waitFor();
    assert.equal(seen.lookups.length, lookups);
    passed++;

    // On Peers `ws` stays that page's own filter: it pins without switching, and stays in the address.
    await follow(page, "#/peers?ws=ws-b");
    await page.locator("main").getByText("@ws-b", { exact: true }).waitFor();
    assert.equal(hashOf(page), "#/peers?ws=ws-b");
    assert.equal(await active(page), "ws-a");
    passed++;

    assert.deepEqual(seen.created.filter((id) => !workspaceIds.includes(id)), [], "Only listed workspaces are ever handed to the SDK");
    await context.close();
  }
  assert.deepEqual(unexpected, [], "Unexpected data requests must never escape interception");
  assert.deepEqual(errors, [], "No browser runtime errors");
  console.log(`PASS: ${passed} workspace link checks across desktop and mobile; no unmocked data requests or runtime errors.`);
} finally {
  await browser.close();
}
