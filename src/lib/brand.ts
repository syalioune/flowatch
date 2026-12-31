// SPDX-License-Identifier: Apache-2.0

import bundledFavicon from "../../branding/flowatch-favicon.svg";
import {
  DEFAULT_DEPLOYMENT_CONFIG,
  getDeploymentConfig,
  LOG_PREFIX,
  resolveBrandAsset,
  SHIPPED_BRAND_ASSETS,
} from "./deployment-config";

/** Browser-tab title: `<screen> · <product name>`, never the name twice. */
export function documentTitle(screenTitle: string): string {
  const { name } = getDeploymentConfig().brand;
  return screenTitle && screenTitle !== name ? `${screenTitle} · ${name}` : name;
}

/** True for Flowatch's own name and logos, shown: only then is the version relevant. */
export function isFlowatchBrand(): boolean {
  const { name, showName, logo } = getDeploymentConfig().brand;
  return (
    showName &&
    name === DEFAULT_DEPLOYMENT_CONFIG.brand.name &&
    (["light", "dark"] as const).every(
      (theme) =>
        logo[theme] === null || logo[theme] === resolveBrandAsset(SHIPPED_BRAND_ASSETS.logo[theme]),
    )
  );
}

/**
 * Set the tab icon. `index.html` carries an empty one, so the Flowatch icon never
 * shows before the configured one. A `<link>` reports no load error, so a
 * configured icon is tried with an `Image` first.
 */
export function applyFavicon(): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) return;
  const { favicon } = getDeploymentConfig().brand;
  if (favicon === null) {
    link.href = bundledFavicon;
    return;
  }
  const probe = new Image();
  probe.onload = () => {
    link.href = favicon;
  };
  probe.onerror = () => {
    console.warn(`${LOG_PREFIX} brand.favicon: could not be loaded, using the default`);
    link.href = bundledFavicon;
  };
  probe.src = favicon;
}
