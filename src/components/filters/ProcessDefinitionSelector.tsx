// SPDX-License-Identifier: Apache-2.0

/**
 * Searchable process-definition picker for the advanced filters.
 *
 * Two kinds of option per definition key:
 *   - "All versions" → sets the KEY filter (processDefinitionKey), which the
 *     engine matches across every deployed version of that definition.
 *   - one entry per version → sets the ID filter (processDefinitionId).
 *
 * The option list is loaded once per open from GET /repository/process-
 * definitions (bounded, tenant-scoped) and narrowed locally while typing —
 * this filters the PICKER's options only; the list results are always queried
 * server-side. Keyboard: ↑/↓ move, Enter selects, Escape closes.
 */

import React from "react";
import { api, type FlowableProcessDefinition } from "../../api";
import { Icon } from "../../components";

export interface DefinitionSelection {
  key: string;
  id: string;
}

export interface ProcessDefinitionSelectorProps {
  id: string;
  value: DefinitionSelection;
  onChange: (next: DefinitionSelection) => void;
  tenantId: string;
}

const OPTION_LIMIT = 500;

interface Option {
  kind: "key" | "version";
  key: string;
  id: string;
  label: string;
  meta: string;
}

function buildOptions(defs: FlowableProcessDefinition[], q: string): Option[] {
  const needle = q.trim().toLowerCase();
  const byKey = new Map<string, FlowableProcessDefinition[]>();
  for (const d of defs) {
    const hay = `${d.name ?? ""} ${d.key} ${d.id}`.toLowerCase();
    if (needle && !hay.includes(needle)) continue;
    const bucket = byKey.get(d.key);
    if (bucket) bucket.push(d);
    else byKey.set(d.key, [d]);
  }
  const out: Option[] = [];
  for (const [key, versions] of byKey) {
    versions.sort((a, b) => b.version - a.version);
    const latest = versions[0];
    out.push({
      kind: "key",
      key,
      id: "",
      label: `${latest?.name || key} — all versions`,
      meta: key,
    });
    for (const d of versions) {
      out.push({
        kind: "version",
        key,
        id: d.id,
        label: `${d.name || d.key} · v${d.version}`,
        meta: d.id,
      });
    }
  }
  return out;
}

export const ProcessDefinitionSelector: React.FC<ProcessDefinitionSelectorProps> = ({
  id,
  value,
  onChange,
  tenantId,
}) => {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [defs, setDefs] = React.useState<FlowableProcessDefinition[] | null>(null);
  const [total, setTotal] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [active, setActive] = React.useState(0);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const searchRef = React.useRef<HTMLInputElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const listId = `${id}-listbox`;

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    api
      .listProcessDefinitions({
        size: OPTION_LIMIT,
        sort: "key",
        order: "asc",
        ...(tenantId ? { tenantId } : {}),
      })
      .then((page) => {
        if (cancelled) return;
        setDefs(page.data);
        setTotal(page.total);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message || "Failed to load definitions");
      });
    setTimeout(() => searchRef.current?.focus(), 0);
    return () => {
      cancelled = true;
    };
  }, [open, tenantId]);

  React.useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const options = React.useMemo(() => buildOptions(defs ?? [], query), [defs, query]);

  const select = (o: Option) => {
    onChange(o.kind === "key" ? { key: o.key, id: "" } : { key: "", id: o.id });
    setOpen(false);
    setQuery("");
    setActive(0);
    triggerRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, Math.max(0, options.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      // Never let Enter inside the picker submit the surrounding filter form.
      e.preventDefault();
      const o = options[active];
      if (o) select(o);
    }
  };

  const display = value.id
    ? value.id
    : value.key
      ? `${value.key} (all versions)`
      : "Any definition";

  return (
    <div className="adv-field adv-def" ref={rootRef}>
      <label htmlFor={id}>Process definition</label>
      <div style={{ display: "flex", gap: 4 }}>
        <button
          id={id}
          ref={triggerRef}
          type="button"
          className="input adv-def-trigger"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => setOpen((o) => !o)}
          data-testid="definition-selector"
          title={display}
        >
          <span
            style={{ overflow: "hidden", textOverflow: "ellipsis" }}
            className={value.id || value.key ? "" : "mute"}
          >
            {display}
          </span>
          <Icon name="chevron" size={11} />
        </button>
        {(value.id || value.key) && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Clear process definition"
            onClick={() => onChange({ key: "", id: "" })}
            data-testid="definition-clear"
          >
            <Icon name="x" size={12} />
          </button>
        )}
      </div>
      {open && (
        <div className="adv-def-pop">
          <input
            ref={searchRef}
            className="input"
            placeholder="Search name or key…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={options[active] ? `${listId}-${active}` : undefined}
            aria-label="Search process definitions"
            data-testid="definition-search"
          />
          <div id={listId} role="listbox" className="adv-def-list" aria-label="Process definitions">
            {error && <div className="adv-def-option mute">{error}</div>}
            {!error && defs === null && <div className="adv-def-option mute">Loading…</div>}
            {!error && defs !== null && options.length === 0 && (
              <div className="adv-def-option mute">No matching definitions</div>
            )}
            {options.map((o, i) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard selection is handled on the combobox input (↑/↓/Enter via aria-activedescendant)
              <div
                key={`${o.kind}-${o.key}-${o.id}`}
                id={`${listId}-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={i === active}
                data-active={i === active ? "1" : "0"}
                data-kind={o.kind}
                className="adv-def-option"
                style={o.kind === "version" ? { paddingLeft: 20 } : undefined}
                onMouseEnter={() => setActive(i)}
                onClick={() => select(o)}
                data-testid={`definition-option-${o.kind}`}
              >
                <span>{o.label}</span>
                <span className="mono">{o.meta}</span>
              </div>
            ))}
            {defs !== null && total > defs.length && (
              <div className="adv-def-option mute">
                Showing the first {defs.length} of {total} definitions — narrow by key in Advanced
                filters.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
