// SPDX-License-Identifier: Apache-2.0

/**
 * Server-side pagination + sorting bar under a list table. Page count comes
 * from the engine's `total`; every change re-queries the engine (no client
 * slicing / sorting).
 */

import type React from "react";
import type { EngineCapabilities } from "../../lib/filters/engine-capabilities";
import { type SortOption, sortUnavailableReason } from "../../lib/filters/query-builders";
import type { QueryTarget } from "../../lib/filters/variables";

export const PAGE_SIZES = [25, 50, 100] as const;

export interface ListPagerProps {
  idPrefix: string;
  page: number;
  size: number;
  total: number;
  onPage: (p: number) => void;
  onSize: (s: number) => void;
  sort: string;
  order: "asc" | "desc";
  sortOptions: SortOption[];
  target: QueryTarget;
  caps: EngineCapabilities;
  onSort: (key: string) => void;
  onOrder: (o: "asc" | "desc") => void;
  disabled?: boolean | undefined;
}

export const ListPager: React.FC<ListPagerProps> = ({
  idPrefix,
  page,
  size,
  total,
  onPage,
  onSize,
  sort,
  order,
  sortOptions,
  target,
  caps,
  onSort,
  onOrder,
  disabled,
}) => {
  const pages = Math.max(1, Math.ceil(total / size));
  const first = total === 0 ? 0 : (page - 1) * size + 1;
  const last = Math.min(total, page * size);
  return (
    <nav
      className="adv-pager"
      aria-label="Pagination and sorting"
      data-testid={`${idPrefix}-pager`}
    >
      <label htmlFor={`${idPrefix}-sort`}>Sort by</label>
      <select
        id={`${idPrefix}-sort`}
        className="select"
        value={sort}
        onChange={(e) => onSort(e.target.value)}
        disabled={disabled}
        data-testid="list-sort"
      >
        {sortOptions.map((o) => {
          const reason = sortUnavailableReason(o, target, caps);
          return (
            <option key={o.key} value={o.key} disabled={!!reason} title={reason ?? undefined}>
              {o.label}
              {reason ? ` (${reason})` : ""}
            </option>
          );
        })}
      </select>
      <button
        type="button"
        className="btn"
        data-size="sm"
        onClick={() => onOrder(order === "asc" ? "desc" : "asc")}
        disabled={disabled}
        aria-label={`Sort order: ${order === "asc" ? "ascending" : "descending"} — toggle`}
        data-testid="list-order"
      >
        {order === "asc" ? "↑ asc" : "↓ desc"}
      </button>
      <span className="adv-pager-spacer" />
      <span data-testid="list-range">
        {first.toLocaleString()}–{last.toLocaleString()} of {total.toLocaleString()}
      </span>
      <label htmlFor={`${idPrefix}-size`} className="sr-only">
        Rows per page
      </label>
      <select
        id={`${idPrefix}-size`}
        className="select"
        value={size}
        onChange={(e) => onSize(Number(e.target.value))}
        disabled={disabled}
        data-testid="list-size"
      >
        {PAGE_SIZES.map((s) => (
          <option key={s} value={s}>
            {s} / page
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn"
        data-size="sm"
        onClick={() => onPage(page - 1)}
        disabled={disabled || page <= 1}
        aria-label="Previous page"
        data-testid="list-prev"
      >
        ‹ Prev
      </button>
      <span aria-live="polite" data-testid="list-page">
        Page {page} / {pages}
      </span>
      <button
        type="button"
        className="btn"
        data-size="sm"
        onClick={() => onPage(page + 1)}
        disabled={disabled || page >= pages}
        aria-label="Next page"
        data-testid="list-next"
      >
        Next ›
      </button>
    </nav>
  );
};
