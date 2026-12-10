// A link from outside the dashboard can name the workspace its page belongs to,
// `#/messages?ws=agents&session=chat-1`, so it opens the same view whichever
// workspace this browser had selected. The shell (WorkspaceLinkGate) switches to
// that workspace and takes `ws` out of the address, which leaves the workspace
// selector free afterwards. Peers keeps `ws` as its own filter
// (peerWorkspaceFilter.ts): there it pins a workspace's peers without switching.

/** The workspace a link names, or null. Never on Peers. */
export function readWorkspaceLink(hash: string): string | null {
  const [route, query = ""] = hash.replace(/^#\/?/, "").split("?");
  if (route === "peers") return null;
  return new URLSearchParams(query).get("ws") || null;
}

/** `hash` without its workspace. Every other parameter stays as written. */
export function withoutWorkspaceLink(hash: string): string {
  const at = hash.indexOf("?");
  if (at < 0) return hash;
  const kept = hash.slice(at + 1).split("&").filter((part) => part && part.split("=")[0] !== "ws");
  return kept.length ? `${hash.slice(0, at)}?${kept.join("&")}` : hash.slice(0, at);
}

/** The list read that finds exactly `workspaceId`. Unlike an SDK read, it creates nothing. */
export function workspaceLinkLookup(workspaceId: string): { size: number; filters: { id: string } } {
  return { size: 1, filters: { id: workspaceId } };
}

export type WorkspaceLinkStep =
  /** The address names no workspace. */
  | { kind: "none" }
  /** Waiting for the lookup: the page must not load for the wrong workspace. */
  | { kind: "checking"; workspaceId: string }
  /** Select it (it may already be selected) and clear the link. */
  | { kind: "open"; workspaceId: string }
  /** The server does not list it: clear the link and stay where we are. */
  | { kind: "missing"; workspaceId: string }
  /** The lookup failed: clear the link and stay where we are. */
  | { kind: "failed"; workspaceId: string };

/**
 * What the shell does with a linked workspace. A workspace is selected only when
 * the lookup returned it: the SDK creates a workspace on first read, so selecting
 * an id from a link unchecked would create whatever a link names.
 */
export function resolveWorkspaceLink(
  linked: string | null,
  active: string | null,
  lookup: { data?: { items: { id: string }[] }; error?: unknown },
): WorkspaceLinkStep {
  if (!linked) return { kind: "none" };
  if (linked === active) return { kind: "open", workspaceId: linked };
  if (lookup.error) return { kind: "failed", workspaceId: linked };
  if (!lookup.data) return { kind: "checking", workspaceId: linked };
  return lookup.data.items.some((w) => w.id === linked)
    ? { kind: "open", workspaceId: linked }
    : { kind: "missing", workspaceId: linked };
}
