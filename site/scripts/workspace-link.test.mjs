import assert from "node:assert/strict";
import test from "node:test";
import {
  readWorkspaceLink,
  resolveWorkspaceLink,
  withoutWorkspaceLink,
  workspaceLinkLookup,
} from "../src/lib/workspaceLink.ts";
import { readPeerWorkspaceFilter } from "../src/lib/peerWorkspaceFilter.ts";
import { readStreamHash } from "../src/lib/messageStream.ts";
import { honcho } from "../src/lib/honcho/client.ts";

test("a link names its workspace on every page but Peers", () => {
  for (const id of ["agents", "research + notes&archive", "日本語", "literal%20id", "all"]) {
    const ws = encodeURIComponent(id);
    assert.equal(readWorkspaceLink(`#/messages?ws=${ws}&session=chat-1`), id);
    assert.equal(readWorkspaceLink(`#/conclusions?session=chat-1&ws=${ws}`), id);
    assert.equal(readWorkspaceLink(`#/sessions?ws=${ws}`), id);
    assert.equal(readWorkspaceLink(`#/?ws=${ws}`), id);
  }
  // On Peers `ws` stays that page's own filter: it pins a workspace's peers without switching.
  assert.equal(readWorkspaceLink("#/peers?ws=agents"), null);
  assert.equal(readPeerWorkspaceFilter("#/peers?ws=agents"), "agents");
});

test("an address without a workspace is no link", () => {
  for (const hash of ["", "#/messages", "#/messages?session=chat-1", "#/messages?ws=", "#/messages?wsx=a&session=ws"]) {
    assert.equal(readWorkspaceLink(hash), null);
  }
  assert.doesNotThrow(() => readWorkspaceLink("#/messages?ws=%E0%A4%A"));
});

test("the workspace comes out of the address and the rest stays as written", () => {
  assert.equal(withoutWorkspaceLink("#/messages?ws=agents&session=chat%201%2Fa"), "#/messages?session=chat%201%2Fa");
  assert.equal(withoutWorkspaceLink("#/messages?session=chat-1&ws=agents&peer=alice"), "#/messages?session=chat-1&peer=alice");
  assert.equal(withoutWorkspaceLink("#/dreams?ws=agents"), "#/dreams");
  assert.equal(withoutWorkspaceLink("#/messages?session=chat-1"), "#/messages?session=chat-1");
  assert.equal(withoutWorkspaceLink("#/messages"), "#/messages");
  // What the Messages page reads afterwards is the session the link named.
  assert.deepEqual(readStreamHash(withoutWorkspaceLink("#/messages?ws=agents&session=chat-1")), { sessionId: "chat-1", peerId: null, q: "" });
  // A spent link is no link.
  assert.equal(readWorkspaceLink(withoutWorkspaceLink("#/messages?ws=agents&session=chat-1")), null);
});

test("the shell switches only to a workspace the server lists", () => {
  const found = { data: { items: [{ id: "agents" }] } };
  assert.deepEqual(resolveWorkspaceLink(null, "hermes", {}), { kind: "none" });
  // The active workspace needs no lookup: the link is only cleared.
  assert.deepEqual(resolveWorkspaceLink("hermes", "hermes", {}), { kind: "open", workspaceId: "hermes" });
  assert.deepEqual(resolveWorkspaceLink("agents", "hermes", {}), { kind: "checking", workspaceId: "agents" });
  assert.deepEqual(resolveWorkspaceLink("agents", "hermes", found), { kind: "open", workspaceId: "agents" });
  assert.deepEqual(resolveWorkspaceLink("agents", null, found), { kind: "open", workspaceId: "agents" });
  // An SDK read creates a missing workspace, so a workspace the list does not return is never selected.
  assert.deepEqual(resolveWorkspaceLink("typo", "hermes", { data: { items: [] } }), { kind: "missing", workspaceId: "typo" });
  assert.deepEqual(resolveWorkspaceLink("agents", "hermes", { data: { items: [{ id: "agents-2" }] } }), { kind: "missing", workspaceId: "agents" });
  assert.deepEqual(resolveWorkspaceLink("agents", "hermes", { error: new Error("down") }), { kind: "failed", workspaceId: "agents" });
});

test("the lookup is one non-creating list read for exactly that workspace", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, method: init.method, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ items: [], total: 0, page: 1, size: 1, pages: 0 }), { headers: { "content-type": "application/json" } });
  });
  await honcho.workspaces.list({ baseUrl: "http://synthetic.invalid:8000" }, workspaceLinkLookup("ws & +"));
  assert.deepEqual(calls, [
    { url: "/api/honcho/v3/workspaces/list?size=1", method: "POST", body: { filters: { id: "ws & +" } } },
  ]);
});
