# AGENTS.md — Agent Operations & Deployment Guide

This document tells AI agents how to configure, extend, verify, and deploy an `obtainium-relay` instance.

## 1. Architecture & Directory Layout

- `config/site.yaml` — Global site metadata (`baseUrl`), default delivery mode (`proxy` or `mirror`), proxy URL template, S3 mirror/retention settings, and GitHub API options. Supports `${VAR}` and `${VAR:-default}` interpolation.
- `apps/<slug>.yaml` — One independent declarative config file per app/release track (validated against `schemas/app.schema.json`).
- `examples/apps/` — Ready-to-copy sample app configs (e.g., `ente-photos.yaml`, `ente-auth.yaml`, `obtainium.yaml`).
- `adapters/<slug>.ts` — Optional custom TypeScript resolvers for repositories/feeds that cannot be handled by `github-releases`.
- `schemas/` — JSON Schemas (`site.schema.json`, `app.schema.json`).
- `src/` — Generic core engine (`config/`, `sources/`, `delivery/`, `generator/`, `sync.ts`, `cli.ts`).
- `tests/` — Vitest unit and integration tests.
- `wrangler.toml` — Cloudflare Workers Static Assets deployment config (serves `./dist`).
- `.github/workflows/sync.yml` — Scheduled CI workflow (runs every 6 hours and deploys to Cloudflare when configured).
- `ADAPTER_GUIDE.md` — Detailed recipe for adding new upstream repositories.

## 2. Hard Rules & Invariants

1. **One config per app**: Every app/release stream must have its own `apps/<slug>.yaml`. Never hardcode app-specific or repo-specific logic inside `src/`.
2. **Do not commit generated/secret files**: Never commit `.env`, `dist/`, `state/`, `build/`, or `node_modules/`.
3. **TOML table ordering in `wrangler.toml`**: Keep top-level `routes = [...]` **above** `[assets]` (otherwise TOML parses `routes` as `assets.routes` and ignores the custom domain).
4. **Always verify before deploy/commit**: Run `npm run typecheck && npm test && npm run validate` after any code or config edit.

## 3. Adding or Updating an App

1. Check `examples/apps/` first, or inspect the upstream repo's releases and APK asset names:
   - Prefer GitHub REST API (`https://api.github.com/repos/<owner>/<repo>/releases?per_page=20`).
   - Note: `src/sources/github.ts` automatically falls back to GitHub HTML releases + `expanded_assets` when unauthenticated API calls hit `403` or `429` rate limits.
   - Verify the exact Android `applicationId` (e.g., `io.ente.photos.independent` vs `io.ente.photos.fdroid`).
2. Copy an example or create `apps/<slug>.yaml` following `schemas/app.schema.json` and `ADAPTER_GUIDE.md`:
   - For monorepos, use `tagRegex` + `versionGroup` to isolate the product's tags (e.g., `^photos-v(\d+\.\d+\.\d+)$`).
   - For unusual non-GitHub or multi-step feeds, create `adapters/<slug>.ts` exporting `resolveRelease(ctx)` and set `source.type: custom`.
3. Validate and dry-run test:
   ```bash
   npm run validate
   npm run sync -- --app <slug> --dry-run
   ```

## 4. Configuring Delivery (`proxy` vs `mirror`)

- **Proxy mode (`proxy`)**:
  - Rewrites upstream download URLs via `delivery.proxy.template` in `config/site.yaml` (or per-app `delivery.proxyTemplate`).
  - Supported placeholders: `{url}`, `{encodedUrl}`, `{host}`, `{path}`.
- **Object Storage Mirror mode (`mirror`)**:
  - Set `delivery.defaultMode: mirror` in `config/site.yaml` (or `delivery.mode: mirror` in a specific `apps/<slug>.yaml`).
  - Provide credentials via environment variables (or CI secrets):
    - `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL`
  - Configure `delivery.mirror.retention.maxFiles` (global or per-app `delivery.retention.maxFiles`).
  - Sync performs `HeadObject` deduplication before uploading and automatically deletes oldest objects when file count for `<keyPrefix>/<slug>/` reaches/exceeds `maxFiles` (current release's files are always protected).

## 5. Syncing & Deploying to Cloudflare

### Instance Configuration

1. Read `config/site.yaml` and set `site.baseUrl` (or `SITE_BASE_URL`) to your deployment's public URL.
2. Read `wrangler.toml`, uncomment and set `account_id` and `routes` (keeping `routes` **above** `[assets]`).

### Local Sync & Manual Deploy

```bash
# 1. Validate configs and run checks
npm run typecheck && npm test && npm run validate

# 2. Sync releases (all enabled apps, or specific --app <slug>)
npm run sync
# Or rebuild static site from cached state/releases.json after config/URL edits:
npm run build-site

# 3. Deploy ./dist to Cloudflare
wrangler deploy
```

### Post-Deploy Verification

Replace `<BASE_URL>` with `site.baseUrl` from `config/site.yaml`:

```bash
curl -fsSI <BASE_URL>/
curl -fsSL <BASE_URL>/apps/<slug>/feed.html
curl -fsS  <BASE_URL>/apps/<slug>/obtainium.json
curl -fsS  <BASE_URL>/obtainium-all.json
```

> **Note**: Use `curl -L` when fetching `.html` files directly (`feed.html`) because Cloudflare Workers Static Assets defaults to `html_handling = "auto-trailing-slash"` and returns `307` redirecting `/feed.html` to `/feed`.

### Scheduled CI Auto-Updates

`.github/workflows/sync.yml` runs on `cron: "0 */6 * * *"` (every 6 hours), `workflow_dispatch`, and pushes to `main`.
To activate automatic CI sync + Cloudflare deploy on GitHub:
1. Add repository secret `CLOUDFLARE_API_TOKEN` (Workers Scripts + Workers Routes + Zone permissions).
2. Add repository variables `SITE_BASE_URL` and `CLOUDFLARE_ACCOUNT_ID`.
3. If using `mirror` mode, also add `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (secrets) and `S3_REGION`, `S3_PUBLIC_BASE_URL` (variables).
