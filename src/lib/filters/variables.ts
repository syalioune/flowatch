// SPDX-License-Identifier: Apache-2.0

/**
 * Variable conditions for the advanced filters → Flowable `QueryVariable`
 * (`{name, operation, value, type}`), identical in flowable-rest 6.7.x and
 * 7.2 (org.flowable.rest.service.api.engine.variable.QueryVariable).
 *
 * Verified engine behaviour (RestResponseFactory.getVariableValue + the
 * `*RestVariableConverter`s, same in 6.7.2 and 7.2.0):
 *   - string  → value must be a JSON string
 *   - integer / long / double → value must be a JSON number
 *   - boolean → value must be a JSON boolean
 *   - date    → value must be an ISO-8601 string (ISO8601DateFormat)
 * The ignore-case and like operations accept string values only (the
 * resources throw "Only string variable values are supported …"). The
 * historic process-instance resource has NO notEqualsIgnoreCase branch
 * (6.7.2 and 7.2.0) — it is rejected there.
 */

export type VariableType = "string" | "integer" | "long" | "double" | "boolean" | "date";

export type VariableOperator =
  | "equals"
  | "notEquals"
  | "equalsIgnoreCase"
  | "notEqualsIgnoreCase"
  | "like"
  | "likeIgnoreCase"
  | "greaterThan"
  | "greaterThanOrEquals"
  | "lessThan"
  | "lessThanOrEquals";

/** Process variable or task-local variable. */
export type VariableScope = "process" | "task";

/** The four POST /query/* endpoints. */
export type QueryTarget = "runtime-process" | "historic-process" | "runtime-task" | "historic-task";

export interface VariableCondition {
  /** Client-only row id (React key / chip removal). Never sent. */
  id: string;
  scope: VariableScope;
  name: string;
  operator: VariableOperator;
  type: VariableType;
  /** Raw UI value; coerced to the JSON type by {@link toQueryVariable}. */
  value: string;
}

/** Flowable's `QueryVariable` request shape. */
export interface QueryVariable {
  name: string;
  operation: VariableOperator;
  value: string | number | boolean;
  type: VariableType;
}

export const VARIABLE_TYPES: { value: VariableType; label: string }[] = [
  { value: "string", label: "String" },
  { value: "integer", label: "Integer" },
  { value: "long", label: "Long" },
  { value: "double", label: "Double" },
  { value: "boolean", label: "Boolean" },
  { value: "date", label: "Date" },
];

export const OPERATOR_LABELS: Record<VariableOperator, string> = {
  equals: "Equals",
  notEquals: "Not equals",
  like: "Like",
  likeIgnoreCase: "Like (ignore case)",
  equalsIgnoreCase: "Equals (ignore case)",
  notEqualsIgnoreCase: "Not equals (ignore case)",
  greaterThan: "Greater than",
  greaterThanOrEquals: "Greater than or equal",
  lessThan: "Less than",
  lessThanOrEquals: "Less than or equal",
};

export const OPERATOR_SYMBOL: Record<VariableOperator, string> = {
  equals: "=",
  notEquals: "≠",
  like: "like",
  likeIgnoreCase: "ilike",
  equalsIgnoreCase: "=ᵢ",
  notEqualsIgnoreCase: "≠ᵢ",
  greaterThan: ">",
  greaterThanOrEquals: "≥",
  lessThan: "<",
  lessThanOrEquals: "≤",
};

const ALL_OPERATORS = Object.keys(OPERATOR_LABELS) as VariableOperator[];
const COMPARISON: VariableOperator[] = [
  "equals",
  "notEquals",
  "greaterThan",
  "greaterThanOrEquals",
  "lessThan",
  "lessThanOrEquals",
];

/** Operators that make sense (and that the engine accepts) for a value type. */
export function operatorsForType(type: VariableType): VariableOperator[] {
  if (type === "string") return ALL_OPERATORS;
  if (type === "boolean") return ["equals", "notEquals"];
  return COMPARISON;
}

/**
 * Why an operator is unavailable on an endpoint, or null when it is supported.
 * Type-driven restrictions are handled by {@link operatorsForType}.
 */
export function operatorUnsupportedReason(
  target: QueryTarget,
  op: VariableOperator,
): string | null {
  if (target === "historic-process" && op === "notEqualsIgnoreCase") {
    return "Not supported by Flowable for historic process instances (completed / all statuses).";
  }
  return null;
}

/** Which variable scopes an endpoint can filter on. */
export function scopesForTarget(target: QueryTarget): VariableScope[] {
  return target === "runtime-task" || target === "historic-task"
    ? ["process", "task"]
    : ["process"];
}

const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;

/** datetime-local ("2026-01-31T14:05") or full ISO → UTC ISO string, else null. */
export function localDateTimeToIso(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export type CoerceResult =
  | { ok: true; value: string | number | boolean }
  | { ok: false; error: string };

/** Coerce the raw UI value to the JSON value the engine's converter expects. */
export function coerceVariableValue(type: VariableType, raw: string): CoerceResult {
  if (type === "string") {
    if (raw === "") return { ok: false, error: "Value is required" };
    return { ok: true, value: raw };
  }
  const v = raw.trim();
  if (v === "") return { ok: false, error: "Value is required" };
  switch (type) {
    case "integer": {
      if (!/^[-+]?\d+$/.test(v)) return { ok: false, error: `"${v}" is not an integer` };
      const n = Number(v);
      if (n < INT32_MIN || n > INT32_MAX) {
        return { ok: false, error: `"${v}" is outside the Integer range — use Long` };
      }
      return { ok: true, value: n };
    }
    case "long": {
      if (!/^[-+]?\d+$/.test(v)) return { ok: false, error: `"${v}" is not a whole number` };
      const n = Number(v);
      if (!Number.isSafeInteger(n)) {
        return {
          ok: false,
          error: `"${v}" exceeds ±9007199254740991 (larger Long values cannot be sent exactly as JSON numbers from the browser)`,
        };
      }
      return { ok: true, value: n };
    }
    case "double": {
      const n = Number(v);
      if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(v) || !Number.isFinite(n)) {
        return { ok: false, error: `"${v}" is not a number` };
      }
      return { ok: true, value: n };
    }
    case "boolean": {
      if (v === "true") return { ok: true, value: true };
      if (v === "false") return { ok: true, value: false };
      return { ok: false, error: `"${v}" is not true / false` };
    }
    case "date": {
      const iso = localDateTimeToIso(v);
      return iso ? { ok: true, value: iso } : { ok: false, error: `"${v}" is not a valid date` };
    }
  }
}

/** Validate a condition against an endpoint and build the QueryVariable. */
export function toQueryVariable(
  c: VariableCondition,
  target: QueryTarget,
): { ok: true; variable: QueryVariable } | { ok: false; error: string } {
  const name = c.name.trim();
  if (!name) return { ok: false, error: "Variable name is required" };
  if (!scopesForTarget(target).includes(c.scope)) {
    return { ok: false, error: `Task-variable conditions are not supported for process instances` };
  }
  if (!operatorsForType(c.type).includes(c.operator)) {
    return {
      ok: false,
      error: `Operator "${OPERATOR_LABELS[c.operator]}" is not available for type ${c.type}`,
    };
  }
  const reason = operatorUnsupportedReason(target, c.operator);
  if (reason) return { ok: false, error: `${OPERATOR_LABELS[c.operator]}: ${reason}` };
  const coerced = coerceVariableValue(c.type, c.value);
  if (!coerced.ok) return { ok: false, error: coerced.error };
  return {
    ok: true,
    variable: { name, operation: c.operator, value: coerced.value, type: c.type },
  };
}

let seq = 0;
export function newVariableCondition(scope: VariableScope = "process"): VariableCondition {
  seq += 1;
  return {
    id: `var-${Date.now().toString(36)}-${seq}`,
    scope,
    name: "",
    operator: "equals",
    type: "string",
    value: "",
  };
}

/** A row the user has started filling in (any non-default content). */
export function isVariableConditionTouched(c: VariableCondition): boolean {
  return c.name.trim() !== "" || c.value !== "";
}
