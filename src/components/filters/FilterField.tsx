// SPDX-License-Identifier: Apache-2.0

/**
 * One labelled filter input for the advanced-filter panels. Presentational:
 * the caller owns the value. A `disabledReason` disables the control AND shows
 * the reason — unsupported filters are never hidden or dropped silently. A text
 * input that holds a value stays editable, so the value can be cleared.
 */

import React from "react";

export interface FilterFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: "text" | "datetime-local" | "number";
  placeholder?: string | undefined;
  hint?: string | null | undefined;
  disabledReason?: string | null | undefined;
  invalid?: boolean | undefined;
  /** Render a <select> with these options instead of an input. */
  options?: { value: string; label: string; disabled?: boolean }[];
  testId?: string | undefined;
}

export const FilterField: React.FC<FilterFieldProps> = ({
  id,
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  hint,
  disabledReason,
  invalid,
  options,
  testId,
}) => {
  // Not disabled under the cursor either: that would drop the focus.
  const [focused, setFocused] = React.useState(false);
  const disabled = !!disabledReason && (!!options || (value === "" && !focused));
  const describedBy = disabledReason || hint ? `${id}-hint` : undefined;
  return (
    <div className="adv-field" data-disabled={disabled ? "1" : "0"}>
      <label htmlFor={id}>{label}</label>
      {options ? (
        <select
          id={id}
          className="select"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          data-testid={testId}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          className="input"
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          data-testid={testId}
          autoComplete="off"
          spellCheck={false}
          inputMode={type === "number" ? "numeric" : undefined}
        />
      )}
      {(disabledReason || hint) && (
        <span id={`${id}-hint`} className="adv-hint">
          {disabledReason ?? hint}
        </span>
      )}
    </div>
  );
};

export interface FilterRangeProps {
  idPrefix: string;
  label: string;
  from: string;
  to: string;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
  type?: "datetime-local" | "number";
  disabledReason?: string | null | undefined;
  invalidFrom?: boolean | undefined;
  invalidTo?: boolean | undefined;
  hint?: string | undefined;
}

/** From / To pair rendered as one grid cell. */
export const FilterRange: React.FC<FilterRangeProps> = ({
  idPrefix,
  label,
  from,
  to,
  onFrom,
  onTo,
  type = "datetime-local",
  disabledReason,
  invalidFrom,
  invalidTo,
  hint,
}) => {
  const disabled = !!disabledReason;
  const hintId = `${idPrefix}-hint`;
  return (
    <fieldset className="adv-field adv-field-range" data-disabled={disabled ? "1" : "0"}>
      <legend className="adv-legend">{label}</legend>
      <div className="adv-range">
        <input
          id={`${idPrefix}-from`}
          className="input"
          type={type}
          aria-label={`${label} from`}
          value={from}
          onChange={(e) => onFrom(e.target.value)}
          disabled={disabled}
          aria-invalid={invalidFrom || undefined}
          aria-describedby={disabledReason || hint ? hintId : undefined}
          data-testid={`${idPrefix}-from`}
        />
        <input
          id={`${idPrefix}-to`}
          className="input"
          type={type}
          aria-label={`${label} to`}
          value={to}
          onChange={(e) => onTo(e.target.value)}
          disabled={disabled}
          aria-invalid={invalidTo || undefined}
          aria-describedby={disabledReason || hint ? hintId : undefined}
          data-testid={`${idPrefix}-to`}
        />
      </div>
      {(disabledReason || hint) && (
        <span id={hintId} className="adv-hint">
          {disabledReason ?? hint}
        </span>
      )}
    </fieldset>
  );
};
