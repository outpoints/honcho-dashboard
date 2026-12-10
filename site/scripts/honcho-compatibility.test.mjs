import assert from "node:assert/strict";
import test from "node:test";
import { getSdk, invalidateSdk } from "../src/lib/honcho/sdk.ts";
import { toApiConclusion, toApiPeer } from "../src/lib/honcho/adapters.ts";
import { honcho } from "../src/lib/honcho/client.ts";
import { HonchoApiError } from "../src/lib/honcho/types.ts";

// Response contracts from plastic-labs/honcho v3.1.0, v3.2.0–v3.2.2, v3.3.0,
// v3.4.0, v3.5.0, v3.6.1, v3.7.0 and v3.8.0, src/schemas/api.py (Conclusion,
// Workspace, Peer) and the chat routes. 3.4.0 adds a server-assigned `uid`
// beside the client-chosen `id`; 3.5 and 3.6 leave these shapes unchanged;
// 3.7.0 adds `auto` to every workspace response; 3.8.0 adds `total_kind` and
// `next_cursor` to every offset page.
const baseConclusion = {
  id: "conclusion-1",
  content: "Prefers morning meetings",
  observer_id: "user-1",
  observed_id: "user-1",
  session_id: null,
  level: "deductive",
  created_at: "2026-09-15T00:00:00Z",
};
const opts = { baseUrl: "http://honcho.test:8000", token: "synthetic-test-token" };
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { "content-type": "application/json" },
});

for (const version of ["3.0.12", "3.1.0", "3.1.2", "3.2.0", "3.2.1", "3.2.2", "3.3.0", "3.4.0", "3.5.0", "3.6.1", "3.7.0", "3.8.0"]) {
  test(`dashboard SDK and raw client preserve Honcho ${version} contracts`, async (t) => {
    invalidateSdk();
    t.after(invalidateSdk);
    const withUid = ["3.4.0", "3.5.0", "3.6.1", "3.7.0", "3.8.0"].includes(version);
    const withAuto = ["3.7.0", "3.8.0"].includes(version);
    const withTotalKind = version === "3.8.0";
    const attributed = !version.startsWith("3.0.") && !version.startsWith("3.1.");
    const conclusion = attributed
      ? { ...baseConclusion, source_ids: ["source-1", "source-2"], times_derived: 4 }
      : baseConclusion;
    const explicit = { ...conclusion, id: "explicit-1", level: "explicit" };
    if (attributed) explicit.source_ids = version === "3.2.0" ? null : [];
    const conclusions = [conclusion, explicit];
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url, init = {}) => {
      const path = new URL(String(url), "http://localhost").pathname.replace(/^\/api\/honcho/, "");
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push({ path, body, headers: new Headers(init.headers) });
      if (path === "/v3/workspaces") {
        return json({ id: "workspace-1", ...(withUid ? { uid: "ws-uid-1" } : {}), ...(withAuto ? { auto: false } : {}) });
      }
      if (path === "/v3/workspaces/workspace-1/peers") {
        return json({ id: "user-1", workspace_id: "workspace-1", ...(withUid ? { uid: "peer-uid-1" } : {}) });
      }
      if (path.endsWith("/chat")) {
        // Fail if an SDK upgrade silently opts the existing UI into 3.2-only options.
        assert.equal(Object.hasOwn(body, "include_evidence"), false);
        return json({ content: "Morning is best" });
      }
      if (path.endsWith("/conclusions/query")) return json(conclusions);
      if (path.endsWith("/conclusions/list")) {
        return json({ items: conclusions, page: 1, size: 25, total: 2, pages: 1, ...(withTotalKind ? { total_kind: "exact", next_cursor: null } : {}) });
      }
      throw new Error(`Unexpected request: ${path}`);
    });

    const sdk = getSdk(opts, "workspace-1");
    const peer = await sdk.peer("user-1");
    assert.equal(await peer.chat("When?", { reasoningLevel: "low" }), "Morning is best");
    // The SDK fills uid from the workspace get-or-create; absent before 3.4.
    assert.equal(sdk.uid, withUid ? "ws-uid-1" : undefined);
    assert.equal(peer.uid, withUid ? "peer-uid-1" : undefined);
    assert.equal(Object.hasOwn(toApiPeer(peer), "uid"), withUid);
    if (!version.startsWith("3.0.")) assert.equal(await sdk.chat("When?", { reasoningLevel: "low" }), "Morning is best");
    const queried = (await peer.conclusions.query("meetings", 50)).map(toApiConclusion);
    assert.deepEqual(queried, conclusions.map((item) => ({
      ...item,
      source_ids: item.source_ids ?? null,
      times_derived: item.times_derived ?? 1,
    })));
    const listed = await honcho.conclusions.list(opts, "workspace-1", { size: 25 });
    assert.deepEqual(listed.items, conclusions);
    assert.equal(listed.total_kind, withTotalKind ? "exact" : undefined);
    assert.ok(calls.every(({ headers }) => headers.get("X-Honcho-Base-Url") === opts.baseUrl));
    const sdkCalls = calls.filter(({ path }) => !path.endsWith("/conclusions/list"));
    assert.ok(sdkCalls.every(({ headers }) => headers.get("authorization") === `Bearer ${opts.token}`));
    assert.ok(sdkCalls.every(({ headers }) => headers.get("X-Honcho-Host")?.startsWith("honcho-typescript/2.11.0")));
    const query = calls.find(({ path }) => path.endsWith("/conclusions/query"));
    assert.deepEqual(query.body, {
      query: "meetings", top_k: 50,
      filters: { observer_id: "user-1", observed_id: "user-1" },
    });
  });
}

test("raw client retains restricted-key errors and Honcho 3.2 provider-unavailable details", async (t) => {
  for (const status of [403, 503]) {
    const detail = status === 403 ? "Workspace access required" : "LLM provider unavailable";
    const mock = t.mock.method(globalThis, "fetch", async () => json({ detail }, status));
    await assert.rejects(honcho.conclusions.query(opts, "workspace-1", { query: "meetings" }), (error) => {
      assert.ok(error instanceof HonchoApiError);
      assert.equal(error.status, status);
      assert.equal(error.message, `HTTP ${status}: ${detail}`);
      return true;
    });
    mock.mock.restore();
  }
});

test("SDK chat surfaces Honcho 3.2 provider failures instead of returning an empty answer", async (t) => {
  invalidateSdk();
  t.after(invalidateSdk);
  t.mock.method(globalThis, "fetch", async (url) => {
    if (new URL(String(url)).pathname === "/v3/workspaces") return json({ id: "workspace-1" });
    return json({ detail: "LLM provider unavailable" }, 503);
  });
  await assert.rejects(getSdk(opts, "workspace-1").chat("When?"), (error) => {
    assert.equal(error.status, 503);
    assert.match(error.message, /LLM provider unavailable/);
    return true;
  });
});
