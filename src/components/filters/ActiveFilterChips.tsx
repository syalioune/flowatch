// SPDX-License-Identifier: Apache-2.0

/** Applied filters as removable chips. Each × removes one filter and re-queries. */

import type React from "react";
import { Icon } from "../../components";
import type { FilterChip } from "../../lib/filters/active-filters";

export interface ActiveFilterChipsProps {
  chips: FilterChip[];
  onRemove: (key: string) => void;
  disabled?: boolean | undefined;
}

export const ActiveFilterChips: React.FC<ActiveFilterChipsProps> = ({
  chips,
  onRemove,
  disabled,
}) => {
  if (chips.length === 0) return null;
  return (
    <ul className="adv-chips" aria-label="Active filters" data-testid="active-filter-chips">
      {chips.map((c) => (
        <li key={c.key} className="adv-chip" data-chip-key={c.key}>
          <span>{c.label}:</span>
          <span className="adv-chip-val" title={c.value}>
            {c.value}
          </span>
          <button
            type="button"
            onClick={() => onRemove(c.key)}
            disabled={disabled}
            aria-label={`Remove filter ${c.label} ${c.value}`}
            data-testid={`remove-chip-${c.key}`}
          >
            <Icon name="x" size={11} />
          </button>
        </li>
      ))}
    </ul>
  );
};
