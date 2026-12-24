// SPDX-License-Identifier: Apache-2.0

/**
 * Shared shell of the advanced-filter area above a list table:
 *
 *   [Filters (N)]  chip chip chip …                      1 234 results
 *   ─────────────────────────────────────────────────────────────────
 *   quick filters (most-used)                     ← collapsible body
 *   ▸ Advanced filters                            ← nested disclosure
 *   Variables  + Add variable
 *   [Apply filters] [Reset filters]   issues / hints
 *
 * The body is a <form>: Enter in any input applies (no query per keystroke).
 * Page-specific fields are passed in as slots; this component owns layout,
 * disclosure state wiring, the issue list and the ARIA contract only.
 */

import type React from "react";
import { Icon } from "../../components";
import type { FilterChip } from "../../lib/filters/active-filters";
import type { FilterIssue } from "../../lib/filters/query-builders";
import { ActiveFilterChips } from "./ActiveFilterChips";

export interface AdvancedFilterPanelProps {
  idPrefix: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  advancedOpen: boolean;
  onAdvancedOpenChange: (open: boolean) => void;
  chips: FilterChip[];
  onRemoveChip: (key: string) => void;
  /** Engine-reported total; null while loading / on error. */
  total: number | null;
  loading?: boolean | undefined;
  /** Validation issues for the DRAFT (block Apply). */
  issues: FilterIssue[];
  dirty: boolean;
  onApply: () => void;
  onReset: () => void;
  quick: React.ReactNode;
  advanced: React.ReactNode;
  variables: React.ReactNode;
  /** Optional note (e.g. detected engine version). */
  note?: React.ReactNode | undefined;
  /**
   * The applied status when it is the DEFAULT (so no removable status chip
   * exists). Rendered as a muted, always-visible chip so the operator can see
   * the list is already narrowed (e.g. to running instances) without opening
   * the panel; clicking it opens the filters. `hint` says what else exists.
   */
  defaultStatus?: { label: string; hint: string } | undefined;
}

export const AdvancedFilterPanel: React.FC<AdvancedFilterPanelProps> = ({
  idPrefix,
  open,
  onOpenChange,
  advancedOpen,
  onAdvancedOpenChange,
  chips,
  onRemoveChip,
  total,
  loading,
  issues,
  dirty,
  onApply,
  onReset,
  quick,
  advanced,
  variables,
  note,
  defaultStatus,
}) => {
  const bodyId = `${idPrefix}-filters-body`;
  const advId = `${idPrefix}-filters-advanced`;
  const canApply = issues.length === 0;
  return (
    <section className="adv-filters" aria-label="Filters" data-testid={`${idPrefix}-filters`}>
      <div className="adv-filters-bar">
        <button
          type="button"
          className="btn"
          data-variant={open ? "primary" : undefined}
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => onOpenChange(!open)}
          data-testid="filters-toggle"
        >
          <Icon name="filter" size={13} />
          Filters
          {chips.length > 0 && (
            <span className="adv-filter-badge" data-testid="filters-active-count">
              <span className="sr-only">Active: </span>
              {chips.length}
            </span>
          )}
        </button>
        {defaultStatus && !chips.some((c) => c.key === "status") && (
          <button
            type="button"
            className="adv-status-default"
            onClick={() => onOpenChange(true)}
            title={defaultStatus.hint}
            aria-label={`Status: ${defaultStatus.label} (default). ${defaultStatus.hint} Open the filters to change it.`}
            data-testid="status-default-chip"
          >
            <span>Status:</span>
            <span className="adv-chip-val">{defaultStatus.label}</span>
          </button>
        )}
        <ActiveFilterChips chips={chips} onRemove={onRemoveChip} disabled={loading} />
        <span className="adv-count" aria-live="polite" data-testid="filters-result-count">
          {loading || total === null ? (
            "Loading…"
          ) : (
            <>
              <b>{total.toLocaleString()}</b> {total === 1 ? "result" : "results"}
            </>
          )}
        </span>
      </div>
      {open && (
        <form
          id={bodyId}
          className="adv-filters-body"
          onSubmit={(e) => {
            e.preventDefault();
            if (canApply) onApply();
          }}
          noValidate
        >
          <div className="adv-grid">{quick}</div>
          <button
            type="button"
            className="adv-section-toggle"
            aria-expanded={advancedOpen}
            aria-controls={advId}
            onClick={() => onAdvancedOpenChange(!advancedOpen)}
            data-testid="advanced-toggle"
          >
            <Icon name="chevron" size={11} />
            Advanced filters
          </button>
          {advancedOpen && (
            <div id={advId} className="adv-grid">
              {advanced}
            </div>
          )}
          {variables}
          {issues.length > 0 && (
            <div className="adv-issues" role="alert" data-testid="filter-issues">
              <b>These filters cannot be executed by the engine:</b>
              <ul>
                {issues.map((i) => (
                  <li key={`${i.field}-${i.message}`}>{i.message}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="adv-actions">
            <button
              type="submit"
              className="btn"
              data-variant="primary"
              disabled={!canApply}
              data-testid="filters-apply"
            >
              <Icon name="search" size={12} />
              Apply filters
            </button>
            <button type="button" className="btn" onClick={onReset} data-testid="filters-reset">
              Reset filters
            </button>
            {dirty && canApply && (
              <span className="mute">Unapplied changes — press Enter or Apply.</span>
            )}
            {note && (
              <span className="mute" style={{ marginLeft: "auto" }}>
                {note}
              </span>
            )}
          </div>
        </form>
      )}
    </section>
  );
};
