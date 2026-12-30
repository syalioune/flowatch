// SPDX-License-Identifier: Apache-2.0

import { getDeploymentConfig } from "./deployment-config";

/** Browser-tab title: `<screen> · <product name>`, never the name twice. */
export function documentTitle(screenTitle: string): string {
  const { name } = getDeploymentConfig().brand;
  return screenTitle && screenTitle !== name ? `${screenTitle} · ${name}` : name;
}
