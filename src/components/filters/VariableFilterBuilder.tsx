// SPDX-License-Identifier: Apache-2.0

/**
 * Dynamic list of variable conditions ("+ Add variable" / remove per row).
 * Conditions are AND-combined by the engine (every QueryVariable narrows the
 * query) — Flowable's REST query API has no OR across variable conditions.
 */

import type React from "react";
import { Icon } from "../../components";
import type { FilterIssue } from "../../lib/filters/query-builders";
import {
  newVariableCondition,
  type QueryTarget,
  type VariableCondition,
} from "../../lib/filters/variables";
import { VariableFilterRow } from "./VariableFilterRow";

export interface VariableFilterBuilderProps {
  conditions: VariableCondition[];
  target: QueryTarget;
  onChange: (next: VariableCondition[]) => void;
  issues: FilterIssue[];
}

export const VariableFilterBuilder: React.FC<VariableFilterBuilderProps> = ({
  conditions,
  target,
  onChange,
  issues,
}) => {
  const errorFor = (id: string) => {
    const msg = issues.find((i) => i.field === `variables.${id}`)?.message;
    return msg ? msg.replace(/^Variable #\d+: /, "") : null;
  };
  return (
    <div>
      <h4 className="adv-section-title">
        Variables{" "}
        <span className="mute" style={{ fontWeight: 400 }}>
          — all conditions must match (AND)
        </span>
      </h4>
      <div className="adv-vars">
        {conditions.map((c, i) => (
          <VariableFilterRow
            key={c.id}
            index={i}
            condition={c}
            target={target}
            error={errorFor(c.id)}
            onChange={(next) => onChange(conditions.map((x) => (x.id === c.id ? next : x)))}
            onRemove={() => onChange(conditions.filter((x) => x.id !== c.id))}
          />
        ))}
      </div>
      <button
        type="button"
        className="btn"
        data-size="sm"
        style={{ marginTop: 8 }}
        onClick={() => onChange([...conditions, newVariableCondition("process")])}
        data-testid="add-variable"
      >
        <Icon name="plus" size={12} />
        Add variable
      </button>
    </div>
  );
};
