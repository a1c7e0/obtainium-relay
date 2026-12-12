import path from "node:path";
import { describe, expect, it } from "vitest";
import type { AppConfig, SiteConfig } from "../src/config/schema.js";
import { resolveRelease } from "../src/sources/index.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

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
    maxPages: 5,
  },
};

describe("custom adapter resolver", () => {
  it("loads and executes adapters/example-custom.ts", async () => {
    const app: AppConfig = {
      slug: "custom-demo",
      enabled: true,
      app: {
        id: "com.example.custom",
        name: "Custom Demo",
        author: "Tester",
      },
      source: {
        type: "custom",
        adapter: "adapters/example-custom.ts",
        options: {
          feedUrl: "https://example.com/custom-feed.json",
        },
      },
    };

    const mockFetch: typeof fetch = async (input) => {
      expect(String(input)).toBe("https://example.com/custom-feed.json");
      return new Response(
        JSON.stringify({
          version: "2.1.0",
          tag: "release-2.1.0",
          publishedAt: "2026-12-11T00:00:00Z",
          releaseUrl: "https://example.com/releases/2.1.0",
          assets: [
            {
              name: "custom-2.1.0.apk",
              url: "https://example.com/downloads/custom-2.1.0.apk",
              size: 42000,
            },
          ],
        }),
        { status: 200 },
      );
    };

    const resolved = await resolveRelease({
      app,
      site: BASE_SITE,
      rootDir: REPO_ROOT,
      fetchImpl: mockFetch,
    });

    expect(resolved.version).toBe("2.1.0");
    expect(resolved.tag).toBe("release-2.1.0");
    expect(resolved.assets[0]?.downloadUrl).toBe(
      "https://example.com/downloads/custom-2.1.0.apk",
    );
  });
});
