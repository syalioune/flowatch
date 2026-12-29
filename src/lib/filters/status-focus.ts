// SPDX-License-Identifier: Apache-2.0

/**
 * Remembers that the status control had the focus when it reloaded its list.
 *
 * A reload can hide or remount the filter panel, which drops the focus to
 * <body>. The mark lives outside React so the panel shown next can take the
 * focus back. It is dropped as soon as the operator uses anything else.
 */

let kept: { id: string; path: string } | null = null;

const trimSlash = (path: string) => path.replace(/\/+$/, "");

const onUse = (e: Event) => {
  const group = `[data-status-switch="${kept?.id}"]`;
  const inside = e.target instanceof Element && e.target.closest(group);
  if (!inside) drop();
};

function drop(): void {
  kept = null;
  document.removeEventListener("focusin", onUse, true);
  document.removeEventListener("pointerdown", onUse, true);
}

export function keepStatusFocus(id: string): void {
  kept = { id, path: trimSlash(window.location.pathname) };
  document.addEventListener("focusin", onUse, true);
  document.addEventListener("pointerdown", onUse, true);
}

/** True when the control `id` should take back a focus that was lost. */
export const shouldRestoreStatusFocus = (id: string): boolean =>
  kept?.id === id && document.activeElement === document.body;

/** Forget the mark when the router goes to another page. */
export function leaveStatusFocus(pathname: string): void {
  if (kept && kept.path !== trimSlash(pathname)) drop();
}
