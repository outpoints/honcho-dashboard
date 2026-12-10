import { parseOptionalJsonObject } from "../json.ts";

export interface SearchFilterInput {
  fromDate?: string;
  toDate?: string;
  metadataJson?: string;
}

export type SearchFilterResult =
  | { ok: true; filters: Record<string, unknown> }
  | { ok: false; error: string };

/** The first or last instant of a `YYYY-MM-DD` day in UTC, or null when the date is invalid. */
export function utcBoundary(date: string, endOfDay: boolean): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const suffix = endOfDay ? "T23:59:59.999Z" : "T00:00:00.000Z";
  const parsed = new Date(`${date}${suffix}`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
  return parsed.toISOString();
}

/** Build the filter shape accepted by Honcho's native message search endpoints. */
export function buildSearchFilters(input: SearchFilterInput): SearchFilterResult {
  const filters: Record<string, unknown> = {};
  const createdAt: Record<string, string> = {};

  if (input.fromDate) {
    const from = utcBoundary(input.fromDate, false);
    if (!from) return { ok: false, error: "From date is invalid." };
    createdAt.gte = from;
  }
  if (input.toDate) {
    const to = utcBoundary(input.toDate, true);
    if (!to) return { ok: false, error: "To date is invalid." };
    createdAt.lte = to;
  }
  if (createdAt.gte && createdAt.lte && createdAt.gte > createdAt.lte) {
    return { ok: false, error: "From date must be on or before the to date." };
  }
  if (Object.keys(createdAt).length) filters.created_at = createdAt;

  const metadata = parseOptionalJsonObject(input.metadataJson ?? "", "Metadata filter");
  if (!metadata.ok) return metadata;
  if (metadata.value) filters.metadata = metadata.value;

  return { ok: true, filters };
}
/**
 * Error text for a failed message search. Honcho 3.7 stops a search that runs
 * past `DB_SEARCH_STATEMENT_TIMEOUT_MS` (60 s by default) and answers 504
 * "Search timed out" instead of running on after the caller gave up; a proxy
 * between the dashboard and Honcho can answer 504 too.
 */
export function describeSearchError(error: unknown, fallback: (error: unknown) => string): string {
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 504) {
    return "The search timed out (HTTP 504). Honcho 3.7+ stops a search after DB_SEARCH_STATEMENT_TIMEOUT_MS, 60 seconds by default, and a proxy in between can time out too. Narrow it with a date or metadata filter, or search one session or peer, then try again.";
  }
  if ((error as { name?: unknown } | null)?.name === "TimeoutError") {
    return "The dashboard stopped waiting for this search. Before 3.7, Honcho keeps running a search after its caller gives up; from 3.7 it stops at DB_SEARCH_STATEMENT_TIMEOUT_MS. Narrow it with a date or metadata filter, or search one session or peer, before trying again.";
  }
  return fallback(error);
}
