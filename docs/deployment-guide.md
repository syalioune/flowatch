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

## Branding and display defaults

You can show your own name, logo and colours in Flowatch, and choose the display settings your users start with. You write one file and mount it. You do not rebuild the image.

You need Flowatch **1.1.0 or later**. Earlier versions ignore some or all of these fields.

### How the file is loaded

- Flowatch reads `/brand/flowatch.config.json` once, each time the page loads. After a change, reload the page. No restart is needed.
- In the image, the file and the Flowatch images are in `/usr/share/nginx/html/brand`.
- A mount on that directory replaces the **whole** directory, including the shipped images. Put every file that your configuration names in your own directory.
- Every field is optional. A field that you leave out uses the Flowatch default.
- Without the file, or if it cannot be read within one second, Flowatch starts with its defaults. Problems other than a missing file are logged as a warning in the browser console.

The file has two parts: `brand` (how Flowatch looks) and `defaults` (the display settings users start with).

### Fields of `brand`

| Field | Value | Default |
|---|---|---|
| `name` | Product name, shown in the sidebar and in browser titles | `Flowatch` |
| `showName` | `false` shows the logo alone, with the name as its accessible name | `true` |
| `logo` | `{ "light": "…", "dark": "…" }`, one per theme. One logo serves both themes. See the sizes below | Flowatch mark |
| `favicon` | Browser-tab icon (SVG, PNG or ICO) | Flowatch icon |
| `accent` | Accent colour, see [Accent colour](#accent-colour) | Flowatch accent of each look |
| `background` | Page background, see [Page background](#page-background) | Background of each look |

**Image paths** are relative to `/brand/`, so put the images next to `flowatch.config.json`.

- Images must come from the same origin as Flowatch. Other origins, `data:`, `javascript:` and `blob:` values are rejected with a console warning, and nothing is requested.
- A favicon that is rejected or cannot be loaded is replaced by the Flowatch one.
- A logo is shown up to 26 px high. Beside the name it is at most 120 px wide; with `showName: false` it can use the width of the sidebar (about 200 px). A wider logo is scaled down.

When a logo is missing or not usable, the sidebar shows:

| Case | With the name (`showName: true`) | With `showName: false` |
|---|---|---|
| No `logo` field | The Flowatch mark | The Flowatch mark alone. Set a `logo` too |
| One theme's logo is rejected | The other theme's logo | The other theme's logo |
| No logo is valid (rejected value or misspelled key) | The Flowatch mark | The Flowatch mark and the name |
| A logo cannot be loaded | The Flowatch mark | The name alone |

The sidebar shows the Flowatch version number only with the Flowatch name and logos. **Settings → About** always shows Flowatch, its version, licence and credits.

### Fields of `defaults`

| Field | Values | Default |
|---|---|---|
| `look` | `editorial`, `terminal`, `industrial` | `editorial` |
| `theme` | `light`, `dark` | `light` |
| `density` | `compact`, `regular`, `comfy` | `regular` |
| `showEndpoints` | `true`, `false` (show the REST endpoint references) | `true` |

**Your defaults and the user's choices:**

- A setting that a user has changed stays theirs. The other settings follow your defaults, also when you change them later.
- **Reset to defaults** in the Tweaks panel discards a user's choices and returns to your defaults.
- One exception applies when upgrading from a version without `defaults`: that version did not record which settings a user had changed, so a saved setting equal to the Flowatch default follows your default.

`showEndpoints: false` is a display preference, **not access control**. The calls to the engine still run, the API Inspector still lists them, and users can switch the references back on. Protect your data in the Flowable engine or your gateway.

### The shipped file

This is the file in the image. It gives the standard Flowatch appearance:

```json
{
  "brand": {
    "name": "Flowatch",
    "showName": true,
    "logo": {
      "light": "flowatch-mark-light.svg",
      "dark": "flowatch-mark-dark.svg"
    },
    "favicon": "flowatch-favicon.svg",
    "accent": {
      "editorial": {
        "light": {
          "color": "oklch(52% 0.16 32)",
          "on": "#fff",
          "soft": "oklch(94% 0.04 32)"
        },
        "dark": {
          "color": "oklch(72% 0.16 32)",
          "on": "oklch(18% 0.02 30)",
          "soft": "oklch(28% 0.06 32)"
        }
      },
      "terminal": {
        "light": {
          "color": "oklch(56% 0.21 264)",
          "on": "#fff",
          "soft": "oklch(94% 0.05 264)"
        },
        "dark": {
          "color": "oklch(72% 0.18 264)",
          "on": "oklch(14% 0.02 260)",
          "soft": "oklch(28% 0.08 264)"
        }
      },
      "industrial": {
        "light": {
          "color": "oklch(52% 0.17 250)",
          "on": "#fff",
          "soft": "oklch(94% 0.045 250)"
        },
        "dark": {
          "color": "oklch(70% 0.18 250)",
          "on": "oklch(15% 0.03 250)",
          "soft": "oklch(28% 0.08 250)"
        }
      }
    }
  },
  "defaults": {
    "look": "editorial",
    "theme": "light",
    "density": "regular",
    "showEndpoints": true
  }
}
```

If you start from this file:

- Remove `logo` and `favicon`, or copy the three Flowatch images into your directory (they are in [public/brand/](../public/brand/)). Otherwise Flowatch logs a warning for each missing image.
- Remove the `accent` entries for `editorial`, `terminal` and `industrial`. They take precedence over your `light` and `dark` entries.

### Company example

`brand/flowatch.config.json`, with `acme-light.svg`, `acme-dark.svg` and `acme-favicon.png` in the same directory:

```json
{
  "brand": {
    "name": "Acme Workflow",
    "showName": false,
    "logo": { "light": "acme-light.svg", "dark": "acme-dark.svg" },
    "favicon": "acme-favicon.png"
  },
  "defaults": { "look": "editorial", "theme": "dark", "density": "regular", "showEndpoints": false }
}
```

With `showName: false`, the name is still used in browser titles.

### Accent colour

`accent` sets the colour of buttons, focus rings and selected rows. Its keys are themes (`light`, `dark`: all three looks) and look names (`editorial`, `terminal`, `industrial`: that look only, per theme). You can use both forms together:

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

- Colours are `#rgb`, `#rrggbb` or `oklch(L C H)`, where `L` is a percentage or a number from 0 to 1, `C` is a plain number (no percentage) and `H` is a number of degrees that may end in `deg`. Transparency and named colours are not accepted.
- A look's entry replaces the entry for all looks as a whole. Fields are never mixed between the two.
- A look and theme without an entry keeps the Flowatch accent.
- The console shows a warning when text on the accent, the accent as text on the page background, or normal text on `soft` has a contrast below 4.5:1. The colour is applied anyway.
- A user who picks another palette in the Tweaks panel sees that palette instead. Choosing **Default** brings your accent back.

### Page background

`background` sets the page background, with the same keys, precedence and colour formats as `accent`. This example gives white pages in the light theme of all three looks, with the colours of the French State's design system (DSFR):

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

### Mounting your directory

In all cases:

- The files are **public**: anyone who can open Flowatch can read them. **Never put credentials in them.**
- Put all files directly in the directory, without subdirectories. In file names, use only letters, digits, `-`, `_` and `.`. Kubernetes needs both rules.

When you mount a directory with Docker or Docker Compose:

- nginx runs as uid 101 in the image. It needs read access to the directory and the files (`chmod 755` for the directory, `chmod 644` for the files).
- Docker does not update an image that is already on your machine. If it is older than 1.1.0, get a newer one first: `docker pull syalioune/flowatch`, or `docker compose --profile flowatch pull flowatch` with Compose.

#### Docker

```bash
docker run -p 5173:8080 -v "$PWD/brand:/usr/share/nginx/html/brand:ro" syalioune/flowatch
```

#### Docker Compose

The `flowatch` service of the [bundled stack](#local-docker-stack) only needs a volume. Create `docker-compose.override.yml` next to `docker-compose.yml`:

```yaml
services:
  flowatch:
    volumes:
      - ./brand:/usr/share/nginx/html/brand:ro
```

Put `flowatch.config.json` and your images in a `brand/` directory next to it, then run:

```bash
chmod 755 brand
chmod 644 brand/*
docker compose --profile flowatch up -d
```

Open exactly `http://localhost:5173`. The bundled engine accepts browser requests from this address only, so `http://127.0.0.1:5173` or a server name does not work. To use another address, set `ALLOWED_ORIGIN` to it (scheme, host and port).

#### Kubernetes

Create a ConfigMap from your directory:

```bash
kubectl create configmap flowatch-brand --from-file=brand/
```

Mount it in the pod template of your Flowatch Deployment:

```yaml
spec:
  containers:
    - name: flowatch
      image: syalioune/flowatch:1.1.0
      ports:
        - containerPort: 8080
      volumeMounts:
        - name: brand
          mountPath: /usr/share/nginx/html/brand
          readOnly: true
  volumes:
    - name: brand
      configMap:
        name: flowatch-brand
```

- The ConfigMap replaces the whole directory, so it must contain every file that your configuration names.
- `kubectl` stores binary images (PNG, ICO) as `binaryData`. A ConfigMap is limited to 1 MiB.
- To change the files, run `kubectl create configmap flowatch-brand --from-file=brand/ --dry-run=client -o yaml | kubectl replace -f -`. The pod receives the change after a short delay.
- Mount the directory, not single files with `subPath`: a `subPath` mount is not updated.

#### Static host

If you serve the built files yourself (see [Production deployment](#production-deployment)), edit `dist/brand/` after the build. You do not need to build again. Each new build, for example for an upgrade, replaces `dist/brand/` with the shipped files: keep your own copy and put it back after every build.

Your server must meet these requirements:

- Flowatch is served at the **root of its origin** (for example `https://flowatch.example.com/`, not `https://example.com/flowatch/`).
- Files under `/brand/` are sent with `Cache-Control: no-cache`, so that a change applies on the next reload.
- A missing file under `/brand/` answers **404**. If the server answers with `index.html` instead, the console shows a "not valid JSON" warning.
- All other unknown paths still answer with `index.html`, so that links to a page work.

### Troubleshooting and limits

Open the browser console. Flowatch warnings about this file start with `[flowatch] flowatch.config.json:`. They never show the value of a field.

| What you see | Cause |
|---|---|
| Flowatch defaults and no warning | The file is missing, nginx cannot enter the directory, or the image is older than 1.1.0 |
| `not loaded (HTTP 403)` | nginx can enter the directory but cannot read the file |
| `not loaded (HTTP …)` with another number | The web server or a proxy answered with that error |
| `not loaded (request failed)` | A network error, or a proxy redirected the request to another origin, for example to a login page |
| `not loaded (not valid JSON)` | The file has a syntax error, or the server answers a missing file with `index.html`. The whole file is ignored |
| `not loaded (timed out)` | The file was not received within one second |
| `unknown field`, `expected …` or `invalid value` after a field name | That field is misspelled or its value is not accepted. The other fields still apply |
| `could not be loaded` after `brand.logo` or `brand.favicon` | The image is missing, not readable or not a valid image |
| `needs 4.5:1` | The contrast of a colour is low. The colour is applied anyway |
| Your `defaults` do not apply in one browser | The user of that browser has changed these settings. **Reset to defaults** in the Tweaks panel removes the changes |
| Your `accent` does not apply | The file still has the shipped `editorial`, `terminal` or `industrial` entries, or the user picked another palette |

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
- **Persistence**: only Flowable's Postgres volume needs backing up. Flowatch itself stores nothing server-side. Its state lives in the browser's `localStorage`, mainly `flowatch.connections.v1` (saved connections) and `flowatch.tweaks.v2` (the user's display choices).
- **Tenant isolation**: Flowable supports multi-tenancy. Flowatch reads tenant IDs via `api.listTenants()` (derived from `/repository/deployments`, since `/identity/tenants` is not available in flowable-rest 7.2) and the active tenant is set via `api.setConfig({ tenantId })`.
