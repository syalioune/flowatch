// SPDX-License-Identifier: Apache-2.0

/**
 * URL search params shared by the advanced-filter list routes:
 * `?page=&size=&sort=&order=`. All optional — an absent value falls back to
 * the last view remembered for this connection/tenant (filter-store.ts), then
 * to the defaults. Malformed values are dropped (`.catch(undefined)`) instead
 * of crashing the route.
 */

import { z } from "zod";
import { type FilterPage, getListView, type ListView, setListView } from "./filter-store";

export const PAGE_SIZE_VALUES = [25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 50;

export const listSearchShape = {
  page: z.coerce.number().int().min(1).max(100000).optional().catch(undefined),
  size: z.coerce
    .number()
    .int()
    .refine((n) => (PAGE_SIZE_VALUES as readonly number[]).includes(n))
    .optional()
    .catch(undefined),
  sort: z
    .string()
    .regex(/^[A-Za-z]{1,40}$/)
    .optional()
    .catch(undefined),
  order: z.enum(["asc", "desc"]).optional().catch(undefined),
};

export interface ListSearch {
  page?: number | undefined;
  size?: number | undefined;
  sort?: string | undefined;
  order?: "asc" | "desc" | undefined;
}

/**
 * URL → remembered view → defaults. Remembers the result.
 *
 * `knownSorts` (the screen's sort-option keys) guards against a hand-edited or
 * stale `?sort=`: an unknown key falls back to the default sort ("") and is
 * never remembered, so it cannot wedge the list on a builder error.
 */
export function resolveListView(
  page: FilterPage,
  search: ListSearch,
  knownSorts?: readonly string[],
): ListView {
  const prev = getListView(page);
  const known = (s: string | undefined): string | undefined =>
    s === undefined || !knownSorts || knownSorts.includes(s) ? s : undefined;
  const view: ListView = {
    page: search.page ?? prev?.page ?? 1,
    size: search.size ?? prev?.size ?? DEFAULT_PAGE_SIZE,
    sort: known(search.sort) ?? known(prev?.sort) ?? "",
    order: search.order ?? prev?.order ?? "desc",
  };
  setListView(page, view);
  return view;
}

/** Thrown by list loaders when applied filters cannot be executed. */
export class FilterValidationError extends Error {
  readonly issues: { field: string; message: string }[];
  constructor(issues: { field: string; message: string }[]) {
    super(
      `Filters cannot be executed by the engine:\n${issues.map((i) => `• ${i.message}`).join("\n")}`,
    );
    this.name = "FilterValidationError";
    this.issues = issues;
  }
}
