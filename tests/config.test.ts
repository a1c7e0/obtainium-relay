import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  interpolateEnv,
  loadAppConfigs,
  loadSiteConfig,
} from "../src/config/loader.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

describe("config loader and schemas", () => {
  it("validates the repository config/site.yaml, apps/*.yaml, and examples/apps/*.yaml", async () => {
    const site = await loadSiteConfig(REPO_ROOT, {
      SITE_BASE_URL: "https://relay.example.com",
    });
    expect(site.site.baseUrl).toBe("https://relay.example.com");
    expect(site.delivery.defaultMode).toBe("proxy");
    expect(site.delivery.mirror.retention.maxFiles).toBe(5);

    const apps = await loadAppConfigs(REPO_ROOT, { includeDisabled: true });
    expect(Array.isArray(apps)).toBe(true);

    const exampleApps = await loadAppConfigs(path.join(REPO_ROOT, "examples"), {
      includeDisabled: true,
    });
    expect(exampleApps.map((a) => a.slug)).toEqual([
      "ente-auth",
      "ente-photos",
      "obtainium",
    ]);
  });

  it("interpolates ${VAR} and ${VAR:-default} placeholders", () => {
    const input = {
      url: "${SITE_BASE_URL:-https://fallback.example.com}",
      token: "${MY_TOKEN}",
      nested: ["${EMPTY_OR_MISSING:-def}"],
    };
    const out = interpolateEnv(input, {
      SITE_BASE_URL: "https://custom.example.com",
      MY_TOKEN: "",
    });
    expect(out).toEqual({
      url: "https://custom.example.com",
      token: "",
      nested: ["def"],
    });
  });

  it("rejects duplicate app slugs", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "relay-cfg-"));
    try {
      await fs.mkdir(path.join(tmp, "apps"), { recursive: true });
      await fs.writeFile(
        path.join(tmp, "apps", "a.yaml"),
        `slug: same-slug
app:
  id: com.example.one
  name: One
  author: A
source:
  type: github-releases
  repo: owner/one
`,
      );
      await fs.writeFile(
        path.join(tmp, "apps", "b.yaml"),
        `slug: same-slug
app:
  id: com.example.two
  name: Two
  author: B
source:
  type: github-releases
  repo: owner/two
`,
      );

      await expect(loadAppConfigs(tmp)).rejects.toThrow(/Duplicate app slug/);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it("rejects invalid regex or missing required fields", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "relay-bad-"));
    try {
      await fs.mkdir(path.join(tmp, "apps"), { recursive: true });
      await fs.writeFile(
        path.join(tmp, "apps", "bad.yaml"),
        `app:
  id: com.example.bad
  name: Bad
  author: A
source:
  type: github-releases
  repo: owner/bad
  tagRegex: "[unclosed"
`,
      );
      await expect(loadAppConfigs(tmp)).rejects.toThrow(/Invalid regular expression/);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
