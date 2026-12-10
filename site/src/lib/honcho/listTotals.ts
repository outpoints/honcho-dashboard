/**
 * List totals from Honcho's offset pages. From 3.6.0 (#1500) the server counts
 * a list only up to `PAGINATION_COUNT_LIMIT` (default 100,000) and reports the
 * limit plus one when there are more; on later pages past the limit, `total`
 * is raised just past the current page so `pages` still reaches the end. So a
 * total above the default limit is a lower bound, not a count.
 *
 * The server does not publish its configured limit. Formatting anything above
 * the default limit as "100,000+" stays true for the default and any larger
 * limit. A smaller configured limit shows its limit plus one as an exact
 * number (documented as a known limitation).
 *
 * Only a server known to predate the cap (`unsupported`) keeps exact totals
 * past the limit; an unknown or still-loading version gets the lower bound,
 * which is true on every server.
 *
 * From 3.8.0 (#1619) every page says how to read its total in `total_kind`.
 * With the server's cache on, a list past the limit reports a background count
 * (`estimate`), a later page can report a lower bound below the limit
 * (`at_least`, one more than its last row while a next page exists), and an
 * empty page after the first an upper bound (`at_most`). When a page carries
 * the field, it decides; without it the rule above applies.
 */

import type { HonchoCapabilityState } from "./capabilities";

export const DEFAULT_PAGINATION_COUNT_LIMIT = 100_000;

export type TotalKind = "exact" | "estimate" | "at_least" | "at_most";

const TOTAL_KINDS: readonly string[] = ["exact", "estimate", "at_least", "at_most"];

/** A page's `total_kind`, or undefined when absent or not one Honcho defines. */
export function readTotalKind(value: unknown): TotalKind | undefined {
  return typeof value === "string" && TOTAL_KINDS.includes(value) ? (value as TotalKind) : undefined;
}

export function totalsMayBeCapped(state: HonchoCapabilityState): boolean {
  return state !== "unsupported";
}

export function totalIsLowerBound(total: number, capped: boolean, kind?: TotalKind): boolean {
  if (kind) return kind === "at_least";
  return capped && total > DEFAULT_PAGINATION_COUNT_LIMIT;
}

/** The total is a count of the rows, not a bound or a background estimate. */
export function totalIsExact(total: number, capped: boolean, kind?: TotalKind): boolean {
  if (kind) return kind === "exact";
  return !totalIsLowerBound(total, capped);
}

/** Three significant figures: 950,040 reads as 950,000. */
function roundEstimate(total: number): number {
  if (total < 1000) return total;
  const step = 10 ** (Math.floor(Math.log10(total)) - 2);
  return Math.round(total / step) * step;
}

export function formatListTotal(total: number, capped: boolean, kind?: TotalKind): string {
  switch (kind) {
    case "exact":
      return total.toLocaleString();
    case "estimate":
      return `≈${roundEstimate(total).toLocaleString()}`;
    case "at_least":
      // The limit plus one means "more than the limit", as the server documents it.
      return `${(total === DEFAULT_PAGINATION_COUNT_LIMIT + 1 ? DEFAULT_PAGINATION_COUNT_LIMIT : total).toLocaleString()}+`;
    case "at_most":
      return `≤${total.toLocaleString()}`;
  }
  return totalIsLowerBound(total, capped)
    ? `${DEFAULT_PAGINATION_COUNT_LIMIT.toLocaleString()}+`
    : total.toLocaleString();
}

/**
 * `pages` comes from the same total, so it is a lower bound too while a next
 * page exists. On the last page the server's total covers every row walked,
 * so the count is exact there.
 */
export function formatPageCount(page: number, pages: number, total: number, capped: boolean, kind?: TotalKind): string {
  if (page < pages && kind === "estimate") return `≈${pages.toLocaleString()}`;
  return totalIsLowerBound(total, capped, kind) && page < pages ? `${pages.toLocaleString()}+` : pages.toLocaleString();
}
