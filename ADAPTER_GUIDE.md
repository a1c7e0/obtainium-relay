# LLM Adapter Guide (`obtainium-relay`)

This guide is designed for LLMs (and humans) adding support for a new repository or Android app to `obtainium-relay`.

## Core Rule

- **One config file per app**: Put each app's configuration in `apps/<slug>.yaml` (validated against `schemas/app.schema.json`).
- **Never hardcode app logic inside `src/`**: Keep `src/` generic. Only add `apps/<slug>.yaml` (and if absolutely necessary, a self-contained adapter in `adapters/<slug>.ts`).

---

## Step 1: Inspect the Target Release Format

Before writing the config, inspect how the upstream repository publishes Android APKs:

1. **Check GitHub Releases API**:
   ```bash
   curl -s "https://api.github.com/repos/<owner>/<repo>/releases?per_page=10" | jq '.[].tag_name'
   ```
2. **Check Asset Names**:
   Look at `assets[].name` in the release you care about:
   - Are there multiple APKs (e.g., `arm64-v8a`, `armeabi-v7a`, `universal`, `fdroid`, `foss`)?
   - Are tags shared across multiple products in a monorepo (like `ente-io/ente` using `photos-v1.x.y`, `auth-v4.x.y`, `desktop-v1.x.y`)?
3. **Check Android Package ID**:
   Confirm the exact Android `applicationId` (e.g., `io.ente.photos.independent` vs `io.ente.photos.fdroid`) so Obtainium tracks the installed APK accurately.

---

## Step 2: Choose Declarative Config vs. Custom Adapter

### Option A: Declarative `github-releases` (Preferred for 90% of repos)

Use `source.type: github-releases` whenever the app publishes `.apk` files on GitHub Releases, even if it's a monorepo or has weird tag prefixes.

Create `apps/<slug>.yaml`:

```yaml
slug: my-app
enabled: true

app:
  id: com.example.myapp
  name: My App
  author: ExampleAuthor
  description: Short description for the catalog page
  categories:
    - Utility

source:
  type: github-releases
  repo: owner/repo
  # Filter tags in monorepos or strip prefixes; capture group 1 becomes the version.
  tagRegex: "^mobile-v(\\d+\\.\\d+\\.\\d+.*)$"
  versionGroup: 1
  # Optional: also filter by release title
  # nameRegex: "Android"
  # Match APK assets
  assetRegex: "\\.apk$"
  # Optional: exclude unwanted flavors (e.g., fdroid, debug)
  excludeAssetRegex: "(fdroid|debug)"
  includePrerelease: false
  # Use "semver" if GitHub published_at timestamps are out of order
  sortBy: publishedAt
  maxPages: 5

# Optional per-app delivery override
# delivery:
#   mode: mirror
#   retention:
#     maxFiles: 3

# Optional Obtainium matching hints
obtainium:
  autoApkFilterByArch: true
  # apkFilterRegEx: "arm64-v8a"
  preferredApkIndex: 0
```

### Option B: Custom Adapter (`adapters/<slug>.ts`)

Use `source.type: custom` when:
- Releases are hosted on a custom JSON/HTML endpoint, Gitea/Forgejo/GitLab with unusual structures, or F-Droid-style indexes.
- Version numbers or APK links require multi-step HTTP lookups.

1. Create `adapters/<slug>.ts` implementing:

```ts
import type { ResolvedRelease, SourceContext } from "../src/sources/types.js";

export async function resolveRelease(
  ctx: SourceContext,
): Promise<ResolvedRelease> {
  const fetchFn = ctx.fetchImpl ?? fetch;
  // Fetch upstream metadata, parse version and APK URLs...
  return {
    version: "1.2.3",
    tag: "v1.2.3",
    publishedAt: new Date().toISOString(),
    releaseUrl: "https://example.com/releases/1.2.3",
    assets: [
      {
        name: "app-arm64.apk",
        downloadUrl: "https://example.com/app-arm64.apk",
        size: 12345678,
        contentType: "application/vnd.android.package-archive",
      },
    ],
  };
}
```

2. Reference it in `apps/<slug>.yaml`:

```yaml
slug: my-custom-app
enabled: true

app:
  id: com.example.custom
  name: My Custom App
  author: ExampleAuthor

source:
  type: custom
  adapter: adapters/my-custom-app.ts
  options:
    feedUrl: https://example.com/releases.json
```

---

## Step 3: Validate and Dry-Run Test

Run these commands before committing:

```bash
npm run validate
npm run sync -- --app <slug> --dry-run
npm run typecheck
npm test
```

Inspect the generated files in `dist/apps/<slug>/`:
- `dist/apps/<slug>/feed.html` should show the extracted `data-release-version` and `<a href="...">` APK links.
- `dist/apps/<slug>/obtainium.json` should have valid JSON with `overrideSource: "HTML"` and `additionalSettings` serialized as a JSON string.
