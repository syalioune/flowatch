# Deployment Guide

Flowatch ships as a static SPA bundle. There is no server-side runtime to deploy — the only moving parts in a Flowatch "deployment" are:

1. The static `dist/` bundle (output of `npm run build`).
2. A reachable Flowable REST engine with CORS configured.

## Local Docker stack

The repo ships a Compose stack at [docker-compose.yml](../docker-compose.yml) that runs both external dependencies for local development.

### Services

| Service    | Image                            | Purpose                                                                                  |
| ---------- | -------------------------------- | ---------------------------------------------------------------------------------------- |
| `postgres` | `postgres:16-alpine`             | Persistence for the Flowable engine. DB/user/password all hard-coded to `flowable`.      |
| `flowable` | `flowable/flowable-rest:7.2.0`   | The BPMN/DMN process engine, exposing the REST API at `/flowable-rest/service` and DMN at `/flowable-rest/dmn-api`. Publishes host `:8080` directly with **native CORS** configured via `flowable.rest.app.cors.*` env vars. Admin user `rest-admin` / password `test`. |
| `flowatch` *(profile: `flowatch`)* | `syalioune/flowatch:${FLOWATCH_TAG:-latest}` | Optional — the published SPA image, served on host `:${FLOWATCH_PORT:-5173}`. Only started when `--profile flowatch` is passed. Use this to demo or self-host without running `npm` / Vite locally. |

Volume `postgres_data` persists the Flowable database between restarts.

### Start / stop / inspect

```bash
docker compose up -d                 # start everything (default services)
docker compose --profile flowatch up -d   # also pull & run the SPA image on :5173
docker compose ps                    # see status
docker compose logs -f flowable      # tail engine logs
docker compose down                  # stop (data preserved)
docker compose down -v               # stop AND wipe Postgres data
```

The `flowatch` profile and `make dev` both bind host port `5173` — pick one. Override with `FLOWATCH_PORT=8081 docker compose --profile flowatch up -d` to run both side-by-side; override `FLOWATCH_TAG` (`develop`, `sha-<short>`, or a version) to track a different image stream.

### Health check

```bash
curl -sf -u rest-admin:test http://localhost:8080/flowable-rest/service/management/engine | jq .
```

Expected: `{ "name": "default", "version": "7.2.0", "resourceUrl": "...", "exception": null }`.

## Native Flowable CORS

Since Story 34.2 (2026-06-17) the bundled stack uses **Flowable's native CORS support** — no nginx sidecar.

### How it works

`flowable-rest:7.2.0` honors `flowable.rest.app.cors.*` Spring Boot properties via environment variables. Spring relaxed-binding converts property names to env vars: dots become underscores, hyphens within a segment are dropped, everything uppercased. The working set (verified live):

```
FLOWABLE_REST_APP_CORS_ENABLED=true
FLOWABLE_REST_APP_CORS_ALLOWEDORIGINS=http://localhost:5173
FLOWABLE_REST_APP_CORS_ALLOWEDHEADERS=Authorization,Content-Type,Accept,X-APIKey
FLOWABLE_REST_APP_CORS_ALLOWEDMETHODS=GET,POST,PUT,DELETE,OPTIONS
FLOWABLE_REST_APP_CORS_ALLOWCREDENTIALS=true
```

The `ALLOWED_ORIGIN` env var (same variable the old nginx used) feeds `FLOWABLE_REST_APP_CORS_ALLOWEDORIGINS` — default `http://localhost:5173`.

The API-key header (see [API gateway / API-key header](#api-gateway--api-key-header)) is not a CORS-safelisted header, so it must be in `ALLOWEDHEADERS` too. The bundled compose file adds `${APIKEY_HEADER:-X-APIKey}`; set `APIKEY_HEADER` to the same value as the SPA's `VITE_APIKEY_HEADER` when you change the name.

### Setting a production origin

```bash
ALLOWED_ORIGIN=https://flowatch.example.com docker compose up -d
```

### ⚠️ Guardrail regression vs the previous nginx setup

The old `40-validate-origin.sh` script failed loud on a malformed `ALLOWED_ORIGIN` (empty, trailing slash, wildcard, comma-list). Flowable's native CORS **does not fail-fast** — a bad value silently produces a bad `Access-Control-Allow-Origin` header and browsers reject all cross-origin requests without an obvious error.

Operators are responsible for ensuring `ALLOWED_ORIGIN` is:
- A single, exact origin (`scheme://host[:port]`) — no trailing slash
- Not a wildcard (`*`) — incompatible with `Allow-Credentials: true`
- Not a comma-separated list — CORS allows only one origin per response header

### Pointing Flowatch at your own Flowable engine

Operators running their own `flowable-rest:7.2.0` no longer need a nginx sidecar. Add the five env vars above to your Flowable deployment (Docker, Kubernetes env, Spring `application.properties`, etc.) and point Flowatch at your engine directly. See [docs/compat.md](compat.md) for the live verification results.

## API gateway / API-key header

If Flowable sits behind an API gateway that expects an API key (e.g. Gravitee, Kong), set the key per connection in **Settings → Connection → Add / Edit → "API key (optional)"**. Flowatch then sends it in a custom header **in addition to** the normal Basic / Bearer / OIDC `Authorization` header. A blank field sends no header.

The header name defaults to `X-APIKey` and is set at **build time** via `VITE_APIKEY_HEADER`. It applies to all connections:

```bash
# dev server (or put the line into .env.local, which is gitignored)
VITE_APIKEY_HEADER=x-gravitee-api-key npm run dev

# static build
VITE_APIKEY_HEADER=x-gravitee-api-key npm run build

# Docker image
docker build --build-arg VITE_APIKEY_HEADER=x-gravitee-api-key -t flowatch:gravitee .
```

Notes:

- **CORS:** the header triggers a preflight, so whoever answers it (the gateway, or the engine when requests go straight to it) must list the header in `Access-Control-Allow-Headers`. Without it the browser blocks every request. For the bundled stack, set `APIKEY_HEADER=<name> docker compose up -d` to match `VITE_APIKEY_HEADER`. For your own engine, add it to `FLOWABLE_REST_APP_CORS_ALLOWEDHEADERS`, e.g. `Authorization,Content-Type,Accept,x-gravitee-api-key`.
- Vite bakes the name into the bundle, so changing it needs a rebuild or a dev-server restart. The published image (`make engine-up-flowatch`) always uses `X-APIKey`.
- An empty or invalid name, or `Authorization`, falls back to `X-APIKey`. The connection modal shows the effective name ("sent as … header").
- **The key is a gateway credential.** It is stored in plaintext in the browser's `localStorage`, like the Basic password. It is shown as `***` in the API Inspector, but **"Copy as curl" puts the real key in the clipboard**, as it does for the Basic password or Bearer/OIDC token. Treat a copied command as a secret.
- **Origin rule:** the key is sent only to the origin (scheme, host and port) of the connection that owns it, i.e. that connection's saved base URL. A request to any other origin goes out without the key header, and "Copy as curl" leaves the key out for it. The connection **Test** button sends the tested connection's own key to the tested URL. "Copy as curl" always uses the active connection's key, so a logged call of another connection on the same origin gets that key, not the one it was sent with. A new URL on the active connection applies at once. A Bearer or OIDC token in a copied command follows the same rule: for a call to another origin, or when there is no valid token, the command carries a placeholder and no API key, and a warning says why. The rule applies to the URL Flowatch requests; it does not cover HTTP redirects returned by the engine or gateway.

## Deployment configuration

The published image reads `/brand/flowatch.config.json` when the app starts. Mount a directory at `/usr/share/nginx/html/brand` to replace it, then reload the page; no rebuild or restart is needed:

```bash
docker run -p 5173:8080 -v "$PWD/brand:/usr/share/nginx/html/brand:ro" syalioune/flowatch
```

```json
{
  "brand": { "name": "Acme Workflow" },
  "defaults": { "look": "editorial", "theme": "dark", "density": "regular", "showEndpoints": false }
}
```

`brand` sets the name, images, accent colour and page background. Each field is optional:

| Field | Value | Built-in |
|---|---|---|
| `name` | Product name, shown in the sidebar and in browser titles | `Flowatch` |
| `showName` | `false` shows the logo alone, with the name as its accessible name | `true` |
| `logo` | `{ "light": "…", "dark": "…" }`, one per theme, shown 26 px high. One logo serves both themes | Flowatch mark |
| `favicon` | Browser-tab icon (SVG, PNG or ICO) | Flowatch icon |
| `accent` | Accent colour, see below | Flowatch accent of each look |
| `background` | Page background, see below | Background of each look |

```json
{
  "brand": {
    "name": "Acme Workflow",
    "logo": { "light": "acme-light.svg", "dark": "acme-dark.svg" },
    "favicon": "acme-favicon.png"
  }
}
```

Image paths are relative to `/brand/`, so put the files next to `flowatch.config.json`. They must stay on the same origin as the app: other origins, `data:`, `javascript:` and `blob:` values are rejected with a console warning and nothing is requested. A rejected logo is replaced by the other theme's logo, or by the built-in mark when neither is valid. A logo or favicon that cannot be loaded is replaced by the built-in one. With `showName: false`, the name is shown instead of a logo that cannot be loaded, and when no logo is valid (rejected value or misspelled key). Mounting over `/brand/` hides the shipped images, so list your own or leave the field out. The version tag beside the name is shown only with the Flowatch name and logos. The About tab always shows Flowatch, its version, licence and credits.

`accent` sets the colour of buttons, focus rings and selected rows. Its keys are themes (`light`, `dark`: all three looks) and look names (`editorial`, `terminal`, `industrial`: that look only, per theme). Both forms may be used together:

```json
{
  "brand": {
    "accent": {
      "light": { "color": "#0052cc", "on": "#ffffff" },
      "dark": { "color": "#6ea8ff", "on": "#0b1a33" },
      "terminal": { "dark": { "color": "oklch(80% 0.15 200)", "on": "#000", "soft": "#10303a" } }
    }
  }
}
```

| Entry field | Value | When omitted |
|---|---|---|
| `color` | The accent. Required: without a valid one the whole entry is ignored | |
| `on` | Text on the accent | The look's own text colour on accent |
| `soft` | Tinted background, for example of selected rows | The accent mixed into the page background (12 % light, 18 % dark) |

- Colours are `#rgb`, `#rrggbb` or `oklch(L C H)`, where `L` is a percentage or a number from 0 to 1 and `H` may end in `deg`. Transparency and named colours are not accepted.
- A look's entry replaces the entry for all looks as a whole: fields are never mixed between the two.
- A look and theme without an entry keeps the Flowatch accent.
- The shipped `flowatch.config.json` lists Flowatch's own accent for every look. If you start from that file, remove those look entries, otherwise they take precedence over your `light` and `dark` entries.
- The console shows a warning when text on the accent, the accent as text on the page background, or normal text on `soft` has a contrast below 4.5:1. The colour is applied anyway.
- A user who picks another palette in the Tweaks panel sees that palette instead; choosing **Default** brings your accent back.

`background` sets the page background, with the same keys, precedence and colour formats as `accent`. This example gives white pages in all three looks, with the colours of the French State's design system (DSFR):

```json
{
  "brand": {
    "accent": {
      "light": { "color": "#000091", "on": "#ffffff", "soft": "#e3e3fd" },
      "dark": { "color": "#8585f6", "on": "#000091", "soft": "#272747" }
    },
    "background": {
      "light": { "color": "#ffffff", "sunken": "#f6f6f6" },
      "dark": { "color": "#161616" }
    }
  }
}
```

| Entry field | Value | When omitted |
|---|---|---|
| `color` | The page background. Required: without a valid one the whole entry is ignored | |
| `sunken` | Sidebar and inset areas | Slightly darker than `color` (the same when `color` is black) |

- Cards, hovered rows and borders always use shades derived from `color`. Text and status colours stay those of the look, so choose a light colour for `light` and a dark one for `dark`.
- A look and theme without an entry keeps its own background. The shipped file has no `background`.
- The console shows a warning when normal, secondary or muted text on the page, sidebar or cards, or the accent as text on the page, has a contrast below 4.5:1. Hovered rows and status colours are not checked. The colour is applied anyway.
- The accent palettes in the Tweaks panel do not change the background.

`defaults` sets the display settings users start with. Each field is optional:

| Field | Values | Built-in |
|---|---|---|
| `look` | `editorial`, `terminal`, `industrial` | `editorial` |
| `theme` | `light`, `dark` | `light` |
| `density` | `compact`, `regular`, `comfy` | `regular` |
| `showEndpoints` | `true`, `false` (show the REST endpoint references) | `true` |

A setting a user has changed stays theirs; the others follow your defaults, also when you change them later. One exception applies when upgrading from a version without `defaults`: that version did not record which settings a user had changed, so a saved setting equal to the built-in value follows your default. **Reset to defaults** in the Tweaks panel discards a user's choices. An invalid or unknown field is ignored with a warning in the browser console.

Without the file, or if it cannot be read within one second, Flowatch starts with its defaults; problems other than a missing file are logged as a warning in the browser console.

- nginx runs as uid 101, which needs read access to the directory and the file (for example `chmod 755` and `chmod 644`). If it cannot enter the directory, the file counts as missing and the defaults apply silently. If it can enter the directory but cannot read the file, nginx answers 403 and the browser console shows a warning.
- The file is **public**: anyone who can open Flowatch can read it. Never put credentials in it.

## Production deployment

The repository's [Dockerfile](../Dockerfile) builds the app and serves it with nginx on port 8080, as a non-root user. CI publishes that image as `syalioune/flowatch` on Docker Hub and `ghcr.io/syalioune/flowatch`:

```bash
docker run -p 5173:8080 syalioune/flowatch
```

The engine requirement and the connection setup in steps 3 and 4 below apply to the image too. To host the static files yourself instead:

1. `npm install && npm run build` — produces `dist/`.
2. Serve `dist/` as static files behind any HTTP server (nginx, Cloudflare Pages, S3+CloudFront, etc.).
3. Provide a Flowable REST engine reachable from the browser with CORS configured (native, or any proxy that sets `Access-Control-Allow-Origin` + `Access-Control-Allow-Credentials: true` for your SPA's origin).
4. Either point users to `Settings → Connection` to set the `baseUrl`, or change the `defaultCfg` in [src/api.ts](../src/api.ts) before building and rebuild.

The Vite build splits vendor code into separate chunks (`bpmn`, `dmn`, `react`, `oidc`) per [vite.config.ts](../vite.config.ts), so the initial bundle stays small until the user opens a modeler or OIDC connection.

## CI/CD

GitHub Actions workflows live under `.github/workflows/`. The pipeline runs on every push to `develop` and on PRs:

| Job | Trigger | What it does |
|---|---|---|
| `check` | push / PR | Biome lint + format check (`npm run check`) |
| `unit` | push / PR | Vitest unit + browser-mode tests (`npm test`) |
| `e2e` | push / PR | Playwright E2E against Docker Compose Flowable engine |
| `build` | push / PR | `npm run build` + dist artifact upload |
| `release` | push to `main` | semantic-release (changelog, GitHub release, npm publish) |

Dependabot runs weekly SHA-pin bumps for both npm and GitHub Actions deps.

## Operational notes

- **Credentials**: `rest-admin` / `test` are hard-coded in [docker-compose.yml](../docker-compose.yml) and in `defaultCfg` of [src/api.ts](../src/api.ts). For any non-local deployment, change both _and_ rotate the Postgres password (`POSTGRES_PASSWORD`).
- **Persistence**: only Flowable's Postgres volume needs backing up. Flowatch itself stores nothing server-side; its only state lives in the browser's `localStorage` under `flowatch.connection.v1`.
- **Tenant isolation**: Flowable supports multi-tenancy. Flowatch reads tenant IDs via `api.listTenants()` (derived from `/repository/deployments`, since `/identity/tenants` is not available in flowable-rest 7.2) and the active tenant is set via `api.setConfig({ tenantId })`.
