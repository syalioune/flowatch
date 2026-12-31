// SPDX-License-Identifier: Apache-2.0

/** Sidebar brand: configured logo, product name and version tag (Story 41.4, FR-67). */

import { useRef, useState } from "react";
import markDark from "../../branding/flowatch-mark-dark.svg";
import markLight from "../../branding/flowatch-mark-light.svg";
import { isFlowatchBrand } from "../lib/brand";
import { getDeploymentConfig, LOG_PREFIX, THEMES } from "../lib/deployment-config";

const BUNDLED = { light: markLight, dark: markDark };

export const Logo = () => {
  const { name, showName, logo } = getDeploymentConfig().brand;
  const [failed, setFailed] = useState<readonly string[]>([]);
  const warned = useRef(new Set<string>());

  const variants = THEMES.map((theme) => {
    const configured = logo[theme];
    const usable = configured !== null && !failed.includes(configured) ? configured : null;
    // With the name hidden, the name (not the bundled mark) replaces a broken logo.
    const bundled = showName || configured === null ? BUNDLED[theme] : null;
    return { theme, configured: usable, src: usable ?? bundled };
  });
  const [light, dark] = variants;
  const shared = light && dark && light.src === dark.src;
  const images = (shared ? [light] : variants).filter((v) => v.src !== null);
  const themeClass = (theme: string) => (shared ? undefined : `brand-logo-${theme}`);
  const nameVariants = showName ? [] : variants.filter((v) => v.src === null);

  const onError = (theme: string, url: string) => {
    if (!warned.current.has(url)) {
      warned.current.add(url);
      console.warn(`${LOG_PREFIX} brand.logo.${theme}: could not be loaded, using the default`);
    }
    setFailed((urls) => (urls.includes(url) ? urls : [...urls, url]));
  };

  // CI stamps branch and PR images with "develop" or "pr-N": no "v" there.
  const version = /^\d/.test(__APP_VERSION__) ? `v${__APP_VERSION__}` : __APP_VERSION__;
  // Beside the name the logo is capped; alone it may use the whole sidebar.
  const markClass = showName ? "brand-mark" : "brand-mark brand-mark-solo";

  const nameElement = (className?: string) => (
    <div className={className ? `brand-name ${className}` : "brand-name"} title={name}>
      {name}
    </div>
  );

  return (
    <div className="brand">
      {images.length > 0 && (
        // A single themed image also hides its box, so no gap stays behind.
        <div
          className={
            images.length === 1 && !shared
              ? `${markClass} ${themeClass(images[0]?.theme ?? "")}`
              : markClass
          }
        >
          {images.map(({ theme, configured, src }) => (
            <img
              key={theme}
              className={themeClass(theme)}
              src={src ?? undefined}
              alt={showName ? "" : name}
              onError={configured ? () => onError(theme, configured) : undefined}
            />
          ))}
        </div>
      )}
      {showName && nameElement()}
      {nameVariants.length > 0 &&
        nameElement(
          nameVariants.length === 1 ? themeClass(nameVariants[0]?.theme ?? "") : undefined,
        )}
      {isFlowatchBrand() && (
        <div className="brand-tag" title={version}>
          {version}
        </div>
      )}
    </div>
  );
};
