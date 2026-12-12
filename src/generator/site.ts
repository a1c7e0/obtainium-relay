import fs from "node:fs/promises";
import path from "node:path";
import type { AppConfig, SiteConfig } from "../config/schema.js";
import type { DeliveredRelease } from "../delivery/index.js";
import {
  renderAppPageHtml,
  renderCatalogHtml,
  renderFeedHtml,
  type CatalogEntry,
} from "./html.js";
import {
  buildObtainiumExport,
  buildObtainiumImportLinks,
} from "./obtainium.js";

export interface SyncedAppRecord {
  app: AppConfig;
  release: DeliveredRelease;
}

export async function generateSite(params: {
  outDir: string;
  site: SiteConfig;
  records: SyncedAppRecord[];
}): Promise<void> {
  const { outDir, site, records } = params;
  await fs.mkdir(outDir, { recursive: true });

  const catalogEntries: CatalogEntry[] = [];
  const obtainiumConfigs = [];

  for (const { app, release } of records) {
    const obtainium = buildObtainiumImportLinks(app, site);
    catalogEntries.push({ app, release, obtainium });
    obtainiumConfigs.push(obtainium.config);

    const appOutDir = path.join(outDir, "apps", app.slug);
    await fs.mkdir(appOutDir, { recursive: true });

    await Promise.all([
      fs.writeFile(
        path.join(appOutDir, "feed.html"),
        renderFeedHtml(app, release),
        "utf8",
      ),
      fs.writeFile(
        path.join(appOutDir, "index.html"),
        renderAppPageHtml(app, release, obtainium, site),
        "utf8",
      ),
      fs.writeFile(
        path.join(appOutDir, "obtainium.json"),
        JSON.stringify(obtainium.config, null, 2) + "\n",
        "utf8",
      ),
      fs.writeFile(
        path.join(appOutDir, "metadata.json"),
        JSON.stringify(
          {
            slug: app.slug,
            app: app.app,
            release,
            obtainium: {
              deepLink: obtainium.deepLink,
              redirectLink: obtainium.redirectLink,
            },
          },
          null,
          2,
        ) + "\n",
        "utf8",
      ),
    ]);
  }

  const exportBundle = buildObtainiumExport(obtainiumConfigs);
  const catalogJson = {
    generatedAt: new Date().toISOString(),
    site: site.site,
    apps: catalogEntries.map(({ app, release, obtainium }) => ({
      slug: app.slug,
      id: app.app.id,
      name: app.app.name,
      author: app.app.author,
      version: release.version,
      tag: release.tag,
      publishedAt: release.publishedAt,
      deliveryMode: release.deliveryMode,
      feedUrl: `${site.site.baseUrl.replace(/\/+$/, "")}/apps/${app.slug}/feed.html`,
      obtainiumConfigUrl: `${site.site.baseUrl.replace(/\/+$/, "")}/apps/${app.slug}/obtainium.json`,
      redirectLink: obtainium.redirectLink,
      assets: release.assets,
    })),
  };

  await Promise.all([
    fs.writeFile(
      path.join(outDir, "index.html"),
      renderCatalogHtml(catalogEntries, site),
      "utf8",
    ),
    fs.writeFile(
      path.join(outDir, "obtainium-all.json"),
      JSON.stringify(exportBundle, null, 2) + "\n",
      "utf8",
    ),
    fs.writeFile(
      path.join(outDir, "catalog.json"),
      JSON.stringify(catalogJson, null, 2) + "\n",
      "utf8",
    ),
  ]);
}
