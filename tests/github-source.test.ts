import { describe, expect, it } from "vitest";
import type { AppConfig, SiteConfig } from "../src/config/schema.js";
import { compareVersions, resolveGitHubRelease } from "../src/sources/github.js";

const BASE_SITE: SiteConfig = {
  site: {
    title: "Test Relay",
    baseUrl: "https://relay.example.com",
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
    maxPages: 3,
  },
};

function makeEntePhotosApp(
  overrides: Partial<Extract<AppConfig["source"], { type: "github-releases" }>> = {},
): AppConfig {
  return {
    slug: "ente-photos",
    enabled: true,
    app: {
      id: "io.ente.photos.independent",
      name: "Ente Photos",
      author: "Ente",
    },
    source: {
      type: "github-releases",
      repo: "ente-io/ente",
      tagRegex: "^photos-v(\\d+\\.\\d+\\.\\d+.*)$",
      versionGroup: 1,
      assetRegex: "\\.apk$",
      includePrerelease: false,
      sortBy: "publishedAt",
      ...overrides,
    },
  };
}

describe("github-releases source resolver", () => {
  it("filters monorepo releases like ente-io/ente and skips drafts/prereleases/non-APK releases", async () => {
    const page1 = [
      {
        tag_name: "desktop-v1.7.10",
        name: "Ente Desktop v1.7.10",
        draft: false,
        prerelease: false,
        published_at: "2026-12-10T10:00:00Z",
        html_url: "https://github.com/ente-io/ente/releases/tag/desktop-v1.7.10",
        assets: [
          {
            name: "ente-desktop-1.7.10.AppImage",
            browser_download_url: "https://github.com/ente-io/ente/releases/download/desktop-v1.7.10/ente-desktop-1.7.10.AppImage",
            size: 1000,
          },
        ],
      },
      {
        tag_name: "photos-v1.4.0-beta.1",
        name: "Ente Photos Beta",
        draft: false,
        prerelease: true,
        published_at: "2026-12-09T10:00:00Z",
        assets: [
          {
            name: "ente-photos-1.4.0-beta.1-arm64.apk",
            browser_download_url: "https://github.com/ente-io/ente/releases/download/photos-v1.4.0-beta.1/ente-photos-1.4.0-beta.1-arm64.apk",
            size: 2000,
          },
        ],
      },
      {
        tag_name: "photos-v1.3.72",
        name: "Ente Photos Draft",
        draft: true,
        prerelease: false,
        published_at: "2026-12-08T10:00:00Z",
        assets: [
          {
            name: "ente-photos-1.3.72.apk",
            browser_download_url: "https://github.com/ente-io/ente/releases/download/photos-v1.3.72/ente-photos-1.3.72.apk",
            size: 2000,
          },
        ],
      },
      {
        tag_name: "auth-v4.2.0",
        name: "Ente Auth v4.2.0",
        draft: false,
        prerelease: false,
        published_at: "2026-12-07T10:00:00Z",
        assets: [
          {
            name: "ente-auth-v4.2.0.apk",
            browser_download_url: "https://github.com/ente-io/ente/releases/download/auth-v4.2.0/ente-auth-v4.2.0.apk",
            size: 3000,
          },
        ],
      },
      {
        tag_name: "photos-v1.3.71",
        name: "Ente Photos v1.3.71",
        draft: false,
        prerelease: false,
        published_at: "2026-12-06T10:00:00Z",
        html_url: "https://github.com/ente-io/ente/releases/tag/photos-v1.3.71",
        assets: [
          {
            name: "ente-photos-v1.3.71-arm64-v8a.apk",
            browser_download_url: "https://github.com/ente-io/ente/releases/download/photos-v1.3.71/ente-photos-v1.3.71-arm64-v8a.apk",
            size: 55000000,
          },
          {
            name: "ente-photos-v1.3.71-arm64-v8a.apk.sha256",
            browser_download_url: "https://github.com/ente-io/ente/releases/download/photos-v1.3.71/ente-photos-v1.3.71-arm64-v8a.apk.sha256",
            size: 64,
          },
        ],
      },
    ];

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      expect(url).toContain("/repos/ente-io/ente/releases?per_page=100&page=1");
      return new Response(JSON.stringify(page1), { status: 200 });
    };

    const resolved = await resolveGitHubRelease({
      app: makeEntePhotosApp(),
      site: BASE_SITE,
      rootDir: process.cwd(),
      fetchImpl: mockFetch,
    });

    expect(resolved.version).toBe("1.3.71");
    expect(resolved.tag).toBe("photos-v1.3.71");
    expect(resolved.assets).toHaveLength(1);
    expect(resolved.assets[0]?.name).toBe("ente-photos-v1.3.71-arm64-v8a.apk");
  });

  it("supports multi-page pagination and semver sorting", async () => {
    const fullPage1 = Array.from({ length: 100 }, (_, i) => ({
      tag_name: `desktop-v1.0.${i}`,
      draft: false,
      prerelease: false,
      published_at: "2026-12-10T00:00:00Z",
      assets: [],
    }));

    const page2 = [
      {
        tag_name: "photos-v1.3.70",
        draft: false,
        prerelease: false,
        published_at: "2026-12-08T00:00:00Z",
        assets: [
          {
            name: "photos-1.3.70.apk",
            browser_download_url: "https://github.com/ente-io/ente/releases/download/photos-v1.3.70/photos-1.3.70.apk",
          },
        ],
      },
      {
        tag_name: "photos-v1.4.0",
        draft: false,
        prerelease: false,
        published_at: "2026-12-01T00:00:00Z",
        assets: [
          {
            name: "photos-1.4.0.apk",
            browser_download_url: "https://github.com/ente-io/ente/releases/download/photos-v1.4.0/photos-1.4.0.apk",
          },
        ],
      },
    ];

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("&page=1")) {
        return new Response(JSON.stringify(fullPage1), { status: 200 });
      }
      return new Response(JSON.stringify(page2), { status: 200 });
    };

    const resolved = await resolveGitHubRelease({
      app: makeEntePhotosApp({ sortBy: "semver", maxPages: 2 }),
      site: BASE_SITE,
      rootDir: process.cwd(),
      fetchImpl: mockFetch,
    });

    expect(resolved.version).toBe("1.4.0");
    expect(compareVersions("1.4.0", "1.3.70")).toBeGreaterThan(0);
    expect(compareVersions("1.4.0", "1.4.0-beta.1")).toBeGreaterThan(0);
  });

  it("falls back to GitHub HTML releases and expanded_assets on HTTP 403 rate limit", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith("https://api.github.com/")) {
        return new Response(
          JSON.stringify({ message: "API rate limit exceeded" }),
          { status: 403, statusText: "Forbidden" },
        );
      }
      if (url === "https://github.com/ente/ente/releases?page=1") {
        return new Response(
          `
          <div>
            <a href="/ente/ente/releases/tag/photos-v1.3.72-rc">photos-v1.3.72-rc</a>
            <relative-time datetime="2026-12-11T00:00:00Z"></relative-time>
          </div>
          <div>
            <a href="/ente/ente/releases/tag/auth-v4.4.27">auth-v4.4.27</a>
            <relative-time datetime="2026-12-10T00:00:00Z"></relative-time>
          </div>
          <div>
            <a href="/ente/ente/releases/tag/photos-v1.3.71">photos-v1.3.71</a>
            <relative-time datetime="2026-12-06T10:00:00Z"></relative-time>
          </div>
        `,
          { status: 200 },
        );
      }
      if (
        url ===
        "https://github.com/ente/ente/releases/expanded_assets/photos-v1.3.71"
      ) {
        return new Response(
          `
          <ul>
            <li><a href="/ente/ente/releases/download/photos-v1.3.71/ente-photos-v1.3.71.apk">ente-photos-v1.3.71.apk</a></li>
            <li><a href="/ente/ente/releases/download/photos-v1.3.71/ente-photos-v1.3.71.apk.sha256">sha256</a></li>
          </ul>
        `,
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    };

    const resolved = await resolveGitHubRelease({
      app: makeEntePhotosApp({
        repo: "ente/ente",
        tagRegex: "^photos-v(\\d+\\.\\d+\\.\\d+)$",
      }),
      site: BASE_SITE,
      rootDir: process.cwd(),
      fetchImpl: mockFetch,
    });

    expect(resolved.version).toBe("1.3.71");
    expect(resolved.tag).toBe("photos-v1.3.71");
    expect(resolved.publishedAt).toBe("2026-12-06T10:00:00Z");
    expect(resolved.assets).toHaveLength(1);
    expect(resolved.assets[0]?.name).toBe("ente-photos-v1.3.71.apk");
    expect(resolved.assets[0]?.downloadUrl).toBe(
      "https://github.com/ente/ente/releases/download/photos-v1.3.71/ente-photos-v1.3.71.apk",
    );
  });
});
