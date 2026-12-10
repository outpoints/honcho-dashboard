"use client";

import { useHonchoCapabilities } from "./useCapabilities";
import { formatListTotal, formatPageCount, readTotalKind, totalIsExact, totalsMayBeCapped, type TotalKind } from "./listTotals";

/**
 * Format and test REST list totals for the active server (see `listTotals.ts`).
 * Pass a page's `total_kind` where the page is at hand; it is used only on a
 * server whose pages carry it (3.8+), so an older server keeps the 3.6 rule.
 */
export function useListTotal() {
  const capabilities = useHonchoCapabilities();
  const capped = totalsMayBeCapped(capabilities.cappedListTotals);
  const kinds = capabilities.listTotalKinds === "available";
  const kindOf = (kind?: TotalKind | null) => (kinds ? readTotalKind(kind) : undefined);
  return {
    format: (total: number, kind?: TotalKind | null) => formatListTotal(total, capped, kindOf(kind)),
    /** False for a bound or an estimate: say "more" rather than a number of rows left. */
    isExact: (total: number, kind?: TotalKind | null) => totalIsExact(total, capped, kindOf(kind)),
    pages: (page: number, pages: number, total: number, kind?: TotalKind | null) => formatPageCount(page, pages, total, capped, kindOf(kind)),
  };
}
