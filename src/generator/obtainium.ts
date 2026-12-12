import type { AppConfig, SiteConfig } from "../config/schema.js";

export interface ObtainiumAppConfig {
  id: string;
  url: string;
  author: string;
  name: string;
  preferredApkIndex: number;
  overrideSource: "HTML";
  categories: string[];
  additionalSettings: string;
}

export interface ObtainiumExportBundle {
  apps: ObtainiumAppConfig[];
}

export interface ObtainiumImportLinks {
  config: ObtainiumAppConfig;
  deepLink: string;
  redirectLink: string;
}

export function buildObtainiumAppConfig(
  app: AppConfig,
  site: SiteConfig,
): ObtainiumAppConfig {
  const baseUrl = site.site.baseUrl.replace(/\/+$/, "");
  const feedUrl = `${baseUrl}/apps/${app.slug}/feed.html`;

  const additionalSettingsObj = {
    intermediateLink: [],
    customLinkFilterRegex: ".*\\.apk(\\?.*)?$",
    filterByLinkText: false,
    matchLinksOutsideATags: false,
    skipSort: true,
    reverseSort: false,
    sortByLastLinkSegment: false,
    versionExtractWholePage: true,
    requestHeader: [],
    versionExtractionRegEx: 'data-release-version="([^"]+)"',
    matchGroupToUse: "1",
    versionDetection: true,
    trackOnly: false,
    apkFilterRegEx: app.obtainium?.apkFilterRegEx ?? "",
    invertAPKFilter: false,
    autoApkFilterByArch: app.obtainium?.autoApkFilterByArch ?? true,
  };

  return {
    id: app.app.id,
    url: feedUrl,
    author: app.app.author,
    name: app.app.name,
    preferredApkIndex: app.obtainium?.preferredApkIndex ?? 0,
    overrideSource: "HTML",
    categories: app.app.categories ?? [],
    additionalSettings: JSON.stringify(additionalSettingsObj),
  };
}

export function buildObtainiumExport(
  configs: ObtainiumAppConfig[],
): ObtainiumExportBundle {
  return { apps: configs };
}

export function buildObtainiumDeepLink(config: ObtainiumAppConfig): string {
  return `obtainium://app/${encodeURIComponent(JSON.stringify(config))}`;
}

export function buildObtainiumRedirectLink(config: ObtainiumAppConfig): string {
  const deepLink = buildObtainiumDeepLink(config);
  return `https://apps.obtainium.imranr.dev/redirect.html?r=${encodeURIComponent(deepLink)}`;
}

export function buildObtainiumImportLinks(
  app: AppConfig,
  site: SiteConfig,
): ObtainiumImportLinks {
  const config = buildObtainiumAppConfig(app, site);
  return {
    config,
    deepLink: buildObtainiumDeepLink(config),
    redirectLink: buildObtainiumRedirectLink(config),
  };
}
