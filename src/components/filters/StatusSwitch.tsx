// SPDX-License-Identifier: Apache-2.0

/**
 * One-click status control of the list filter bar (Story 40.14). Presentational:
 * the caller owns the value and the reasons why an option is blocked.
 *
 * WAI-ARIA radio pattern: one tab stop, arrows move the focus AND select. A
 * blocked option keeps `aria-disabled` instead of `disabled` so it stays
 * focusable and can report why it is blocked.
 */

import React from "react";
import type { FilterIssue } from "../../lib/filters/query-builders";
import { keepStatusFocus, shouldRestoreStatusFocus } from "../../lib/filters/status-focus";

export interface StatusOption {
  value: string;
  label: string;
}

export interface StatusSwitchProps {
  idPrefix: string;
  /** The applied status. May be none of the options (Active / Suspended). */
  value: string;
  options: readonly StatusOption[];
  /** Per option value: why the applied filters cannot run with that status. */
  blocked: Record<string, FilterIssue[]>;
  /** Called for blocked options too; the caller shows the reason. */
  onSelect: (value: string) => void;
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export const StatusSwitch: React.FC<StatusSwitchProps> = ({
  idPrefix,
  value,
  options,
  blocked,
  onSelect,
}) => {
  const groupRef = React.useRef<HTMLDivElement | null>(null);
  const labelId = `${idPrefix}-status-label`;
  const tabStop = options.some((o) => o.value === value) ? value : options[0]?.value;
  const isBlocked = (v: string) => (blocked[v]?.length ?? 0) > 0;

  // A layout effect also runs again when a hidden Suspense tree is shown.
  React.useLayoutEffect(() => {
    if (!shouldRestoreStatusFocus(idPrefix)) return;
    groupRef.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus();
  }, [idPrefix]);

  const select = (button: HTMLElement | null | undefined, next: string) => {
    button?.focus();
    if (next !== value && !isBlocked(next)) keepStatusFocus(idPrefix);
    onSelect(next);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = STEP[e.key];
    if (step === undefined || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const at = (index + step + options.length) % options.length;
    const next = options[at];
    const radios = groupRef.current?.querySelectorAll<HTMLElement>('[role="radio"]');
    if (next) select(radios?.[at], next.value);
  };

  return (
    <div className="adv-status">
      <span id={labelId}>Status:</span>
      <div
        ref={groupRef}
        role="radiogroup"
        aria-labelledby={labelId}
        className="adv-status-options"
        data-status-switch={idPrefix}
        data-testid="status-switch"
      >
        {options.map((o, i) => (
          // biome-ignore lint/a11y/useSemanticElements: a native radio cannot stay focusable while blocked, nor use the shared .seg-btn look.
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            aria-disabled={isBlocked(o.value) || undefined}
            tabIndex={o.value === tabStop ? 0 : -1}
            className="seg-btn"
            data-on={o.value === value ? "1" : "0"}
            onClick={(e) => select(e.currentTarget, o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            data-testid={`status-switch-${o.value}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
};
