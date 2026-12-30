// SPDX-License-Identifier: Apache-2.0

/**
 * Story 41.1 (FR-65, Pattern P-007): display preferences carried as `<html>`
 * attributes. Hiding the endpoint references is a display choice, not an access
 * control: the calls still run and the API Inspector still lists them.
 */
export function applyEndpointVisibility(value: unknown): void {
  document.documentElement.dataset.endpoints = value === false ? "hidden" : "shown";
}
