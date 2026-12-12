import fs from "node:fs/promises";
import path from "node:path";
import type { S3Client } from "@aws-sdk/client-s3";
import { loadAppConfigs, loadSiteConfig } from "./config/loader.js";
import type { AppConfig, SiteConfig } from "./config/schema.js";
import { deliverRelease, type DeliveredRelease } from "./delivery/index.js";
import { generateSite, type SyncedAppRecord } from "./generator/site.js";
import { resolveRelease } from "./sources/index.js";

export interface StateFile {
  updatedAt: string;
  apps: Record<string, DeliveredRelease>;
}

export interface SyncOptions {
  rootDir: string;
  outDir?: string;
  filterSlug?: string;
  dryRun?: boolean;
  fetchImpl?: typeof fetch;
  s3Client?: S3Client;
  env?: Record<string, string | undefined>;
}

export interface SyncFailure {
  slug: string;
  error: string;
}

export interface SyncReport {
  site: SiteConfig;
  succeeded: SyncedAppRecord[];
  failed: SyncFailure[];
}

export async function readState(statePath: string): Promise<StateFile> {
  try {
    const raw = await fs.readFile(statePath, "utf8");
    const parsed = JSON.parse(raw) as StateFile;
    return {
      updatedAt: parsed.updatedAt ?? new Date(0).toISOString(),
      apps: parsed.apps ?? {},
    };
  } catch {
    return {
      updatedAt: new Date(0).toISOString(),
      apps: {},
    };
  }
}

export async function writeState(
  statePath: string,
  state: StateFile,
): Promise<void> {
  await fs.mkdir(path.dirname(statePath), { recursive: true });
  await fs.writeFile(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
}

export async function runSync(options: SyncOptions): Promise<SyncReport> {
  const {
    rootDir,
    outDir = path.join(rootDir, "dist"),
    filterSlug,
    dryRun = false,
    fetchImpl,
    s3Client,
    env = process.env,
  } = options;

  const site = await loadSiteConfig(rootDir, env);
  const apps = await loadAppConfigs(rootDir, { filterSlug, env });
  const statePath = path.join(rootDir, "state", "releases.json");
  const state = await readState(statePath);

  const succeeded: SyncedAppRecord[] = [];
  const failed: SyncFailure[] = [];

  for (const app of apps) {
    try {
      const resolved = await resolveRelease({
        app,
        site,
        rootDir,
        fetchImpl,
        githubToken: env.GITHUB_TOKEN,
      });

      const delivered = await deliverRelease({
        app,
        site,
        release: resolved,
        dryRun,
        s3Client,
        fetchImpl,
        env,
      });

      succeeded.push({ app, release: delivered });
      state.apps[app.slug] = delivered;
      console.log(
        `[ok] ${app.slug}: v${delivered.version} (${delivered.deliveryMode}, ${delivered.assets.length} asset(s))`,
      );
      if (delivered.retention && delivered.retention.deletedKeys.length > 0) {
        console.log(
          `     retention: ${dryRun ? "would delete" : "deleted"} ${delivered.retention.deletedKeys.length} old file(s)`,
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failed.push({ slug: app.slug, error: message });
      console.error(`[error] ${app.slug}: ${message}`);
    }
  }

  if (!dryRun) {
    state.updatedAt = new Date().toISOString();
    await writeState(statePath, state);
  }

  // When building the static site, include all enabled apps that have state
  // (or the ones just synced when running in dry-run).
  const allEnabledApps = await loadAppConfigs(rootDir, { env });
  const recordsForSite = collectRecordsForSite(allEnabledApps, state, succeeded);

  await generateSite({
    outDir,
    site,
    records: recordsForSite,
  });

  return { site, succeeded, failed };
}

function collectRecordsForSite(
  allEnabledApps: AppConfig[],
  state: StateFile,
  justSynced: SyncedAppRecord[],
): SyncedAppRecord[] {
  const bySlug = new Map<string, DeliveredRelease>();
  for (const [slug, rel] of Object.entries(state.apps)) {
    bySlug.set(slug, rel);
  }
  for (const rec of justSynced) {
    bySlug.set(rec.app.slug, rec.release);
  }

  const records: SyncedAppRecord[] = [];
  for (const app of allEnabledApps) {
    const release = bySlug.get(app.slug);
    if (release) {
      records.push({ app, release });
    }
  }
  return records;
}

export async function runBuildSite(options: {
  rootDir: string;
  outDir?: string;
  env?: Record<string, string | undefined>;
}): Promise<number> {
  const {
    rootDir,
    outDir = path.join(rootDir, "dist"),
    env = process.env,
  } = options;
  const site = await loadSiteConfig(rootDir, env);
  const apps = await loadAppConfigs(rootDir, { env });
  const statePath = path.join(rootDir, "state", "releases.json");
  const state = await readState(statePath);

  const records = collectRecordsForSite(apps, state, []);
  await generateSite({ outDir, site, records });
  return records.length;
}
