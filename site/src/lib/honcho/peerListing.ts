import type { Honcho, Peer } from "@honcho-ai/sdk";
import { honcho, type HonchoClientOptions } from "./client.ts";
import type { ApiPeer } from "./types.ts";

export const PEER_LIST_PAGE_SIZE = 100;
/** 1,000,000 peers at 100 per page; stop rather than spin forever. */
const MAX_PEER_PAGES = 10_000;

/**
 * List every peer in a workspace.
 *
 * Honcho caps a peers response at 100 items and lists peers oldest first, so a
 * picker that reads only the first page silently loses the newest peers. The
 * SDK's Page.toArray() follows the page metadata (cursor mode on Honcho 3.8+).
 * The SDK client get-or-creates its workspace: use this for the active
 * workspace only, and `listAllPeersRaw` for a workspace named by a link or filter.
 */
export async function listAllPeers(client: Pick<Honcho, "peers">): Promise<Peer[]> {
  const firstPage = await client.peers({ size: PEER_LIST_PAGE_SIZE });
  return firstPage.toArray();
}

/**
 * Every peer of a workspace through the non-creating list read. An unknown
 * workspace fails with Honcho's error instead of being created.
 */
export async function listAllPeersRaw(opts: HonchoClientOptions, workspaceId: string): Promise<ApiPeer[]> {
  const items: ApiPeer[] = [];
  for (let page = 1; page <= MAX_PEER_PAGES; page++) {
    const result = await honcho.peers.list(opts, workspaceId, { page, size: PEER_LIST_PAGE_SIZE });
    items.push(...result.items);
    if (!result.items.length || !result.pages || page >= result.pages) return items;
  }
  throw new Error("The peer list exceeded the page limit.");
}
