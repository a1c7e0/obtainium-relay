import { describe, expect, it } from "vitest";
import type { AppConfig, SiteConfig } from "../src/config/schema.js";
import type { DeliveredRelease } from "../src/delivery/index.js";
import { renderFeedHtml } from "../src/generator/html.js";
import {
  buildObtainiumAppConfig,
  buildObtainiumDeepLink,
  buildObtainiumExport,
  buildObtainiumRedirectLink,
} from "../src/generator/obtainium.js";

const SITE: SiteConfig = {
  site: {
    title: "Obtainium Relay",
    baseUrl: "https://relay.example.com/",
  },
  delivery: {
    defaultMode: "proxy",
    proxy: { template: "https://gh-proxy.com/{url}" },
    mirror: {
      region: "auto",
      keyPrefix: "apps",
      forcePathStyle: false,
      retention: { maxFiles: 5 },
    },
  },
  github: {
    apiBaseUrl: "https://api.github.com",
    maxPages: 5,
  },
};

const APP: AppConfig = {
  slug: "ente-photos",
  enabled: true,
  app: {
    id: "io.ente.photos.independent",
    name: "Ente Photos",
    author: "Ente",
    categories: ["Photos"],
  },
  source: {
    type: "github-releases",
    repo: "ente-io/ente",
    tagRegex: "^photos-v(\\d+\\.\\d+\\.\\d+.*)$",
    versionGroup: 1,
    assetRegex: "\\.apk$",
    includePrerelease: false,
    sortBy: "publishedAt",
  },
  obtainium: {
    autoApkFilterByArch: true,
    apkFilterRegEx: "arm64",
    preferredApkIndex: 0,
  },
};

const RELEASE: DeliveredRelease = {
  version: "1.3.71",
  tag: "photos-v1.3.71",
  publishedAt: "2026-12-06T10:00:00Z",
  deliveryMode: "proxy",
  assets: [
    {
      name: "ente-photos-v1.3.71-arm64-v8a.apk",
      downloadUrl:
        "https://github.com/ente-io/ente/releases/download/photos-v1.3.71/ente-photos-v1.3.71-arm64-v8a.apk",
      originalUrl:
        "https://github.com/ente-io/ente/releases/download/photos-v1.3.71/ente-photos-v1.3.71-arm64-v8a.apk",
      deliveredUrl:
        "https://gh-proxy.com/https://github.com/ente-io/ente/releases/download/photos-v1.3.71/ente-photos-v1.3.71-arm64-v8a.apk",
      size: 55000000,
    },
  ],
};

describe("Obtainium config and feed.html generator", () => {
  it("generates valid Obtainium config whose regexes accurately parse feed.html", () => {
    const config = buildObtainiumAppConfig(APP, SITE);
    expect(config.id).toBe("io.ente.photos.independent");
    expect(config.url).toBe("https://relay.example.com/apps/ente-photos/feed.html");
    expect(config.overrideSource).toBe("HTML");
    expect(typeof config.additionalSettings).toBe("string");

    const settings = JSON.parse(config.additionalSettings) as {
      versionExtractionRegEx: string;
      matchGroupToUse: string;
      customLinkFilterRegex: string;
      apkFilterRegEx: string;
      autoApkFilterByArch: boolean;
    };
    expect(settings.apkFilterRegEx).toBe("arm64");
    expect(settings.autoApkFilterByArch).toBe(true);

    const feedHtml = renderFeedHtml(APP, RELEASE);

    // Execute the exact versionExtractionRegEx against generated feed.html
    const versionRe = new RegExp(settings.versionExtractionRegEx);
    const versionMatch = versionRe.exec(feedHtml);
    expect(versionMatch).not.toBeNull();
    const groupIdx = Number.parseInt(settings.matchGroupToUse, 10);
    expect(versionMatch?.[groupIdx]).toBe("1.3.71");

    // Extract hrefs and verify customLinkFilterRegex matches the APK URL
    const hrefMatches = [...feedHtml.matchAll(/href="([^"]+)"/g)].map(
      (m) => m[1] ?? "",
    );
    const linkFilterRe = new RegExp(settings.customLinkFilterRegex);
    const matchedLinks = hrefMatches.filter((href) => linkFilterRe.test(href));
    expect(matchedLinks).toEqual([RELEASE.assets[0]?.deliveredUrl]);
  });

  it("builds valid Obtainium export bundle, deep link, and redirect link", () => {
    const config = buildObtainiumAppConfig(APP, SITE);
    const bundle = buildObtainiumExport([config]);
    expect(bundle.apps).toHaveLength(1);

    const deepLink = buildObtainiumDeepLink(config);
    expect(deepLink.startsWith("obtainium://app/")).toBe(true);
    const decoded = JSON.parse(
      decodeURIComponent(deepLink.slice("obtainium://app/".length)),
    );
    expect(decoded.id).toBe("io.ente.photos.independent");

    const redirectLink = buildObtainiumRedirectLink(config);
    expect(redirectLink).toContain("https://apps.obtainium.imranr.dev/redirect.html?r=");
  });
});
