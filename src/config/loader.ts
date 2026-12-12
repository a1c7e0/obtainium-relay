import fs from "node:fs/promises";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import {
  AppConfigInputSchema,
  SiteConfigSchema,
  type AppConfig,
  type SiteConfig,
} from "./schema.js";

const ENV_PLACEHOLDER_RE = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

/**
 * Recursively interpolates `${VAR}` and `${VAR:-default}` placeholders in strings.
 */
export function interpolateEnv(
  value: unknown,
  env: Record<string, string | undefined> = process.env,
): unknown {
  if (typeof value === "string") {
    return value.replace(ENV_PLACEHOLDER_RE, (_match, name: string, fallback?: string) => {
      const resolved = env[name];
      if (resolved !== undefined && resolved !== "") {
        return resolved;
      }
      return fallback ?? "";
    });
  }
  if (Array.isArray(value)) {
    return value.map((item) => interpolateEnv(item, env));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = interpolateEnv(v, env);
    }
    return out;
  }
  return value;
}

/**
 * Loads and validates `config/site.yaml`.
 */
export async function loadSiteConfig(
  rootDir: string,
  env: Record<string, string | undefined> = process.env,
): Promise<SiteConfig> {
  const sitePath = path.join(rootDir, "config", "site.yaml");
  const rawText = await fs.readFile(sitePath, "utf8");
  const parsed = parseYaml(rawText);
  const interpolated = interpolateEnv(parsed, env);
  const result = SiteConfigSchema.safeParse(interpolated);
  if (!result.success) {
    throw new Error(
      `Invalid site config at ${sitePath}:\n${result.error.issues
        .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
        .join("\n")}`,
    );
  }
  return result.data;
}

/**
 * Loads and validates all `apps/*.yaml` / `apps/*.yml` configurations.
 */
export async function loadAppConfigs(
  rootDir: string,
  options: {
    filterSlug?: string;
    includeDisabled?: boolean;
    env?: Record<string, string | undefined>;
  } = {},
): Promise<AppConfig[]> {
  const appsDir = path.join(rootDir, "apps");
  const env = options.env ?? process.env;
  let entries: string[];
  try {
    entries = await fs.readdir(appsDir);
  } catch (err) {
    throw new Error(`Failed to read apps directory at ${appsDir}: ${String(err)}`);
  }

  const yamlFiles = entries
    .filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))
    .sort();

  const configs: AppConfig[] = [];
  const seenSlugs = new Set<string>();
  const seenAppIds = new Map<string, string>();

  for (const fileName of yamlFiles) {
    const fullPath = path.join(appsDir, fileName);
    const stem = fileName.replace(/\.ya?ml$/, "");
    const rawText = await fs.readFile(fullPath, "utf8");
    const parsed = parseYaml(rawText);
    const interpolated = interpolateEnv(parsed, env);

    const validated = AppConfigInputSchema.safeParse(interpolated);
    if (!validated.success) {
      throw new Error(
        `Invalid app config at ${fullPath}:\n${validated.error.issues
          .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
          .join("\n")}`,
      );
    }

    const slug = validated.data.slug ?? stem;
    if (!/^[a-z0-9-]+$/.test(slug)) {
      throw new Error(
        `Invalid derived slug "${slug}" from ${fileName}: must match ^[a-z0-9-]+$`,
      );
    }

    if (seenSlugs.has(slug)) {
      throw new Error(`Duplicate app slug "${slug}" found in ${fileName}`);
    }
    seenSlugs.add(slug);

    const existingIdOwner = seenAppIds.get(validated.data.app.id);
    if (existingIdOwner) {
      throw new Error(
        `Duplicate Android package id "${validated.data.app.id}" in ${fileName} (already used by ${existingIdOwner})`,
      );
    }
    seenAppIds.set(validated.data.app.id, slug);

    configs.push({
      ...validated.data,
      slug,
    });
  }

  let filtered = configs;
  if (!options.includeDisabled) {
    filtered = filtered.filter((c) => c.enabled);
  }
  if (options.filterSlug) {
    filtered = filtered.filter((c) => c.slug === options.filterSlug);
    if (filtered.length === 0) {
      throw new Error(`No enabled app config found for slug "${options.filterSlug}"`);
    }
  }

  return filtered;
}
