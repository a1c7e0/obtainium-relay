import type { AppConfig, SiteConfig } from "../config/schema.js";
import type { DeliveredRelease } from "../delivery/index.js";
import type { ObtainiumImportLinks } from "./obtainium.js";

export interface CatalogEntry {
  app: AppConfig;
  release: DeliveredRelease;
  obtainium: ObtainiumImportLinks;
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatBytes(bytes?: number): string {
  if (bytes === undefined || Number.isNaN(bytes)) return "Unknown size";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(1)} ${units[idx]}`;
}

/**
 * Renders the minimal, deterministic feed.html consumed by Obtainium's HTML source.
 * Only the latest release's APK links are included so Obtainium picks them directly.
 */
export function renderFeedHtml(
  app: AppConfig,
  release: DeliveredRelease,
): string {
  const escapedName = escapeHtml(app.app.name);
  const escapedVersion = escapeHtml(release.version);
  const escapedTag = escapeHtml(release.tag);
  const escapedPublished = escapeHtml(release.publishedAt);

  const assetItems = release.assets
    .map((asset) => {
      const href = escapeHtml(asset.deliveredUrl);
      const label = escapeHtml(asset.name);
      return `      <li><a href="${href}">${label}</a> (${escapeHtml(formatBytes(asset.size))})</li>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="obtainium-version" content="${escapedVersion}" />
  <title>${escapedName} - Obtainium Feed</title>
</head>
<body>
  <main>
    <h1>${escapedName}</h1>
    <p>Version: <span data-release-version="${escapedVersion}">${escapedVersion}</span></p>
    <p>Tag: <code>${escapedTag}</code> | Published: <time datetime="${escapedPublished}">${escapedPublished}</time></p>
    <h2>APK Downloads</h2>
    <ul>
${assetItems}
    </ul>
  </main>
</body>
</html>
`;
}

const BASE_STYLES = `
  :root {
    --bg: #0f172a;
    --card: #1e293b;
    --border: #334155;
    --text: #f8fafc;
    --muted: #94a3b8;
    --accent: #38bdf8;
    --accent-hover: #0ea5e9;
    --btn-text: #0f172a;
    --badge-bg: #0f172a;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.5;
  }
  .container {
    max-width: 960px;
    margin: 0 auto;
    padding: 2rem 1rem 4rem;
  }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    margin-bottom: 2rem;
    padding-bottom: 1rem;
    border-bottom: 1px solid var(--border);
  }
  .muted { color: var(--muted); }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
    gap: 1rem;
  }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 1.25rem;
  }
  .badge {
    display: inline-block;
    padding: 0.15rem 0.5rem;
    border-radius: 999px;
    font-size: 0.75rem;
    background: var(--badge-bg);
    border: 1px solid var(--border);
    color: var(--muted);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 1rem;
  }
  .btn {
    display: inline-block;
    padding: 0.45rem 0.85rem;
    border-radius: 8px;
    font-size: 0.875rem;
    font-weight: 600;
    background: var(--accent);
    color: var(--btn-text);
    text-decoration: none;
  }
  .btn:hover { background: var(--accent-hover); text-decoration: none; }
  .btn-secondary {
    background: transparent;
    color: var(--text);
    border: 1px solid var(--border);
  }
  .btn-secondary:hover { background: rgba(255,255,255,0.06); }
  pre {
    background: #020617;
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 1rem;
    overflow-x: auto;
    font-size: 0.8rem;
  }
  ul.asset-list {
    list-style: none;
    padding: 0;
    margin: 0.75rem 0 0;
  }
  ul.asset-list li {
    padding: 0.6rem 0;
    border-bottom: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
  }
  ul.asset-list li:last-child { border-bottom: none; }
`;

export function renderAppPageHtml(
  app: AppConfig,
  release: DeliveredRelease,
  obtainium: ObtainiumImportLinks,
  site: SiteConfig,
): string {
  const escapedSiteTitle = escapeHtml(site.site.title);
  const escapedName = escapeHtml(app.app.name);
  const escapedId = escapeHtml(app.app.id);
  const escapedAuthor = escapeHtml(app.app.author);
  const escapedVersion = escapeHtml(release.version);
  const escapedTag = escapeHtml(release.tag);
  const escapedPublished = escapeHtml(release.publishedAt);
  const escapedDesc = app.app.description ? escapeHtml(app.app.description) : "";

  const assetRows = release.assets
    .map((asset) => {
      return `      <li>
        <div>
          <a href="${escapeHtml(asset.deliveredUrl)}">${escapeHtml(asset.name)}</a>
          <div class="muted" style="font-size: 0.8rem;">${escapeHtml(formatBytes(asset.size))} · <a href="${escapeHtml(asset.originalUrl)}">Upstream</a></div>
        </div>
        <a class="btn btn-secondary" href="${escapeHtml(asset.deliveredUrl)}">Download APK</a>
      </li>`;
    })
    .join("\n");

  const formattedJson = escapeHtml(JSON.stringify(obtainium.config, null, 2));

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapedName} - ${escapedSiteTitle}</title>
  <style>${BASE_STYLES}</style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <div class="muted" style="font-size: 0.875rem;"><a href="../../index.html">&larr; ${escapedSiteTitle}</a></div>
        <h1 style="margin: 0.25rem 0;">${escapedName}</h1>
        <div class="muted">${escapedAuthor} · <code>${escapedId}</code></div>
      </div>
      <div>
        <span class="badge">v${escapedVersion}</span>
        <span class="badge">${escapeHtml(release.deliveryMode)}</span>
      </div>
    </div>

    ${escapedDesc ? `<p>${escapedDesc}</p>` : ""}

    <div class="card" style="margin-bottom: 1.25rem;">
      <h2 style="margin-top: 0;">Import into Obtainium</h2>
      <p class="muted">Use the one-click import link or download the Obtainium JSON configuration.</p>
      <div class="actions">
        <a class="btn" href="${escapeHtml(obtainium.redirectLink)}">Add to Obtainium (Web Redirect)</a>
        <a class="btn btn-secondary" href="${escapeHtml(obtainium.deepLink)}">Deep Link (obtainium://)</a>
        <a class="btn btn-secondary" href="obtainium.json" download="${escapeHtml(app.slug)}-obtainium.json">obtainium.json</a>
        <a class="btn btn-secondary" href="feed.html">feed.html</a>
      </div>
    </div>

    <div class="card" style="margin-bottom: 1.25rem;">
      <h2 style="margin-top: 0;">Latest Release (${escapedTag})</h2>
      <div class="muted" style="font-size: 0.875rem;">
        Published: ${escapedPublished}
        ${release.releaseUrl ? ` · <a href="${escapeHtml(release.releaseUrl)}">Upstream Release</a>` : ""}
      </div>
      <ul class="asset-list">
${assetRows}
      </ul>
    </div>

    <div class="card">
      <h2 style="margin-top: 0;">Obtainium Configuration JSON</h2>
      <pre>${formattedJson}</pre>
    </div>
  </div>
</body>
</html>
`;
}

export function renderCatalogHtml(
  entries: CatalogEntry[],
  site: SiteConfig,
): string {
  const escapedTitle = escapeHtml(site.site.title);
  const escapedDesc = site.site.description
    ? escapeHtml(site.site.description)
    : "";

  const cards = entries
    .map(({ app, release, obtainium }) => {
      const slug = escapeHtml(app.slug);
      const firstApk = release.assets[0];
      return `      <article class="card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
          <div>
            <h2 style="margin:0;font-size:1.15rem;"><a href="apps/${slug}/index.html">${escapeHtml(app.app.name)}</a></h2>
            <div class="muted" style="font-size:0.8rem;">${escapeHtml(app.app.author)} · <code>${escapeHtml(app.app.id)}</code></div>
          </div>
          <span class="badge">v${escapeHtml(release.version)}</span>
        </div>
        ${app.app.description ? `<p class="muted" style="font-size:0.875rem;">${escapeHtml(app.app.description)}</p>` : ""}
        <div class="muted" style="font-size:0.8rem;">
          Mode: <strong>${escapeHtml(release.deliveryMode)}</strong> · Assets: ${release.assets.length}
        </div>
        <div class="actions">
          <a class="btn" href="${escapeHtml(obtainium.redirectLink)}">Add to Obtainium</a>
          <a class="btn btn-secondary" href="apps/${slug}/index.html">Details</a>
          ${firstApk ? `<a class="btn btn-secondary" href="${escapeHtml(firstApk.deliveredUrl)}">APK</a>` : ""}
        </div>
      </article>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapedTitle}</title>
  <style>${BASE_STYLES}</style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <h1 style="margin:0;">${escapedTitle}</h1>
        ${escapedDesc ? `<p class="muted" style="margin:0.35rem 0 0;">${escapedDesc}</p>` : ""}
      </div>
      <div class="actions" style="margin-top:0;">
        <a class="btn" href="obtainium-all.json" download="obtainium-all.json">Export All (obtainium-all.json)</a>
        <a class="btn btn-secondary" href="catalog.json">catalog.json</a>
      </div>
    </div>

    <section class="grid">
${cards}
    </section>
  </div>
</body>
</html>
`;
}
