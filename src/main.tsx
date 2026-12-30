// SPDX-License-Identifier: Apache-2.0

import { createRouter, RouterProvider } from "@tanstack/react-router";
import ReactDOM from "react-dom/client";
import { applyFavicon } from "./lib/brand";
import { applyBrandAccent } from "./lib/brand-accent";
import { applyBrandBackground } from "./lib/brand-background";
import { getDeploymentConfig, loadDeploymentConfig } from "./lib/deployment-config";
import { applyDisplayPrefs } from "./lib/display-prefs";
import { onRouterLoad } from "./lib/filters/list-loader";
import { installStrategyForActiveConnection } from "./lib/install-auth-strategy";
import { resolveOidcProviderConfig } from "./lib/oidc-accessor";
import { loadConnections, setActiveConnection } from "./lib/saved-connections";
import { BUILT_IN_TWEAKS, readTweakChoices } from "./lib/tweaks-storage";
// Self-hosted IBM Plex faces must register before any layout-affecting CSS.
import "./styles/fonts.css";
import "./lib/route-meta";
import { routeTree } from "./routeTree.gen";
import "./styles/index.css";

// bpmn-js assets
import "bpmn-js/dist/assets/diagram-js.css";
import "bpmn-js/dist/assets/bpmn-js.css";
import "bpmn-js/dist/assets/bpmn-font/css/bpmn-embedded.css";

// dmn-js assets.
// `*-controls.css` bundles are load-bearing for the in-cell editing
// popovers (input expression, type selector, predefined values, hit
// policy). Without them, the popovers render unstyled and get clipped /
// hidden by our app chrome.
import "dmn-js/dist/assets/diagram-js.css";
import "dmn-js/dist/assets/dmn-js-shared.css";
import "dmn-js/dist/assets/dmn-js-drd.css";
import "dmn-js/dist/assets/dmn-js-decision-table.css";
import "dmn-js/dist/assets/dmn-js-decision-table-controls.css";
import "dmn-js/dist/assets/dmn-js-literal-expression.css";
import "dmn-js/dist/assets/dmn-js-boxed-expression.css";
import "dmn-js/dist/assets/dmn-js-boxed-expression-controls.css";
import "dmn-js/dist/assets/dmn-font/css/dmn-embedded.css";

// form-js viewer assets (Story 29.1, FR-23). Imported ONCE here alongside the
// bpmn-js / dmn-js block — never per-component (Pattern P-006). `form-js-base`
// carries the structural layout; `form-js` the default theme. Flowatch's
// `data-look` system overrides the visual tokens via src/styles/components.css.
import "@bpmn-io/form-js-viewer/dist/assets/form-js-base.css";
import "@bpmn-io/form-js-viewer/dist/assets/form-js.css";

const router = createRouter({ routeTree });
// Restarts or aborts a list query that is still running (see list-loader.ts).
router.subscribe("onBeforeLoad", ({ toLocation }) => onRouterLoad(toLocation));

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("root element not found");

// Story 28.4 (ADR-009): when the active connection is OIDC, dynamically import
// the react-oidc-context provider (its own `oidc` Vite chunk) and wrap the app
// in <AuthProvider>. For Basic/Bearer users the chunk never loads — the
// tree-shake intent. The dynamic import is the lazy boundary.
//
// Seed api.cfg from the persisted active connection BEFORE the first render so
// the earliest API calls (probe, nav counts, assignee=me username check) use
// the correct base URL and credentials instead of the in-memory defaults.
// setActiveConnection dispatches conn:config-changed and SAVED_CONNECTIONS_CHANGED
// here — no listeners are mounted yet so both are harmless no-ops.
const { activeId: persistedActiveId } = loadConnections();
if (persistedActiveId) {
  try {
    setActiveConnection(persistedActiveId);
  } catch {
    /* stale or corrupt activeId — makeDefaultState heals on next loadConnections call */
  }
}
// Install the AuthStrategy matching the active connection BEFORE the first
// render — otherwise the module-default BasicAuthStrategy (empty creds →
// "Basic Og==") fires on the earliest API calls (probe / nav counts) that run
// in mount effects before app.tsx's install effect swaps it. The app.tsx
// effect + SAVED_CONNECTIONS_CHANGED listener still handle runtime switches.
installStrategyForActiveConnection();

// The first render waits for the deployment configuration (Story 41.2), at most
// one second, so the brand never changes on screen. No top-level await: the
// default build target rejects it. The display settings are applied before
// mounting (Story 41.3), so built-in colours never show before the configured ones.
async function render(el: HTMLElement) {
  await loadDeploymentConfig();
  applyBrandBackground();
  applyBrandAccent();
  applyFavicon(); // not awaited: a slow icon must not delay the first render
  applyDisplayPrefs({
    ...BUILT_IN_TWEAKS,
    ...getDeploymentConfig().defaults,
    ...readTweakChoices(),
  });
  const tree = <RouterProvider router={router} />;
  const oidcCfg = resolveOidcProviderConfig();
  if (oidcCfg) {
    const { renderWithOidc } = await import("./lib/oidc-provider");
    renderWithOidc(el, tree, oidcCfg);
  } else {
    ReactDOM.createRoot(el).render(tree);
  }
}

void render(rootEl);
