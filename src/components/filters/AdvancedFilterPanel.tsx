// SPDX-License-Identifier: Apache-2.0

/**
 * Shared shell of the advanced-filter area above a list table:
 *
 *   [Filters (N)]  Status: [A][B][C]  chip chip …        1 234 results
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

import React from "react";
import { Icon } from "../../components";
import type { FilterChip } from "../../lib/filters/active-filters";
import type { FilterIssue } from "../../lib/filters/query-builders";
import { ActiveFilterChips } from "./ActiveFilterChips";
import { type StatusOption, StatusSwitch } from "./StatusSwitch";

const ANNOUNCE_DELAY_MS = 1000;

/** `text` once it has stopped changing; empty text clears at once. */
function useSettledText(text: string): string {
  const [settled, setSettled] = React.useState("");
  React.useEffect(() => {
    if (!text) {
      setSettled("");
      return;
    }
    const timer = setTimeout(() => setSettled(text), ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

const IssueList: React.FC<{ issues: FilterIssue[]; testId: string }> = ({ issues, testId }) => (
  <div className="adv-issues" data-testid={testId}>
    <b>These filters cannot be executed by the engine:</b>
    <ul>
      {issues.map((i) => (
        <li key={`${i.field}-${i.message}`}>{i.message}</li>
      ))}
    </ul>
  </div>
);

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
  /** The one-click status control: applies at once, without Apply. */
  status: {
    /** The applied status. */
    value: string;
    options: readonly StatusOption[];
    /** Why the APPLIED filters cannot run with that status; empty when they can. */
    issuesFor: (value: string) => FilterIssue[];
    onSwitch: (value: string) => void;
  };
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
  status,
}) => {
  const bodyId = `${idPrefix}-filters-body`;
  const advId = `${idPrefix}-filters-advanced`;
  const canApply = issues.length === 0;
  // Issue messages embed typed values: announce only after a pause. Keyed on the
  // joined string because `issues` is a new array on every render.
  const announced = useSettledText(
    open ? issues.map((i) => i.message.replace(/\.$/, "")).join(". ") : "",
  );
  const count = `${total?.toLocaleString()} ${total === 1 ? "result" : "results"}`;
  const announcedCount = useSettledText(loading || total === null ? "" : count);
  // Only WHICH option was refused is remembered: its reasons follow the filters.
  const [refused, setRefused] = React.useState<string | null>(null);
  const blocked = Object.fromEntries(
    status.options.map((o) => [o.value, o.value === status.value ? [] : status.issuesFor(o.value)]),
  );
  const refusedIssues = refused === null ? [] : (blocked[refused] ?? []);
  if (refused !== null && refusedIssues.length === 0) setRefused(null);
  const selectStatus = (value: string) => {
    const refuse = (blocked[value]?.length ?? 0) > 0;
    setRefused(refuse ? value : null);
    if (!refuse) status.onSwitch(value);
  };
  return (
    <section className="adv-filters" aria-label="Filters" data-testid={`${idPrefix}-filters`}>
      <div className="adv-filters-bar">
        <button
          type="button"
          className="btn"
          data-variant={open ? "primary" : undefined}
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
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
        <StatusSwitch
          idPrefix={idPrefix}
          value={status.value}
          options={status.options}
          blocked={blocked}
          onSelect={selectStatus}
        />
        <ActiveFilterChips chips={chips} onRemove={onRemoveChip} disabled={loading} />
        <span className="adv-count" data-testid="filters-result-count">
          {loading || total === null ? (
            "Loading…"
          ) : (
            <>
              <b>{total.toLocaleString()}</b> {total === 1 ? "result" : "results"}
            </>
          )}
        </span>
        {/* Mounted empty: a live region that appears with its text is not announced. */}
        <span className="sr-only" role="status" data-testid="filters-count-announcer">
          {announcedCount}
        </span>
      </div>
      <div className="adv-refused" role="status" data-testid="status-refused">
        {refusedIssues.length > 0 && <IssueList issues={refusedIssues} testId="status-issues" />}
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
            aria-controls={advancedOpen ? advId : undefined}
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
          {issues.length > 0 && <IssueList issues={issues} testId="filter-issues" />}
          <div className="sr-only" role="status" data-testid="filter-issues-announcer">
            {announced}
          </div>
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
            {note && <span className="mute adv-note">{note}</span>}
          </div>
        </form>
      )}
    </section>
  );
};
