import type { AppConfig } from "../config/schema.js";
import type { ResolvedAsset, ResolvedRelease, SourceContext } from "./types.js";

interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
  content_type?: string;
}

interface GitHubRelease {
  tag_name: string;
  name?: string | null;
  draft: boolean;
  prerelease: boolean;
  published_at?: string | null;
  created_at?: string | null;
  html_url?: string;
  body?: string | null;
  assets: GitHubReleaseAsset[];
}

interface ParsedSemver {
  nums: number[];
  prerelease: string[];
}

function parseSemver(version: string): ParsedSemver | null {
  const cleaned = version.trim().replace(/^v/i, "").split("+")[0] ?? "";
  const match = /^(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?$/.exec(cleaned);
  if (!match) return null;
  const nums = (match[1] ?? "").split(".").map((n) => Number.parseInt(n, 10));
  if (nums.some((n) => Number.isNaN(n))) return null;
  const prerelease = match[2] ? match[2].split(".") : [];
  return { nums, prerelease };
}

/**
 * Compares two version strings. Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  }
  const maxLen = Math.max(pa.nums.length, pb.nums.length);
  for (let i = 0; i < maxLen; i++) {
    const na = pa.nums[i] ?? 0;
    const nb = pb.nums[i] ?? 0;
    if (na !== nb) return na - nb;
  }
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;

  const preLen = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < preLen; i++) {
    const ia = pa.prerelease[i];
    const ib = pb.prerelease[i];
    if (ia === undefined) return -1;
    if (ib === undefined) return 1;
    const isNumA = /^\d+$/.test(ia);
    const isNumB = /^\d+$/.test(ib);
    if (isNumA && isNumB) {
      const diff = Number.parseInt(ia, 10) - Number.parseInt(ib, 10);
      if (diff !== 0) return diff;
    } else if (isNumA !== isNumB) {
      return isNumA ? -1 : 1;
    } else {
      const cmp = ia.localeCompare(ib);
      if (cmp !== 0) return cmp;
    }
  }
  return 0;
}

function sortAndPickBest(
  candidates: ResolvedRelease[],
  sortBy: "publishedAt" | "semver",
  slug: string,
  repo: string,
): ResolvedRelease {
  if (candidates.length === 0) {
    throw new Error(
      `No matching releases with assets found for ${slug} (${repo})`,
    );
  }

  candidates.sort((a, b) => {
    if (sortBy === "semver") {
      const cmp = compareVersions(b.version, a.version);
      if (cmp !== 0) return cmp;
    }
    return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
  });

  const best = candidates[0];
  if (!best) {
    throw new Error(`No matching release found for ${slug}`);
  }
  return best;
}

const PRERELEASE_TAG_RE = /(?:^|[-.])(alpha|beta|rc|pre|dev)(?:[-.\d]|$)/i;

/**
 * Fallback resolver using GitHub's public HTML releases & expanded_assets endpoints
 * when the unauthenticated REST API is rate-limited (HTTP 403 / 429).
 */
export async function resolveGitHubReleaseFromHtml(
  ctx: SourceContext,
): Promise<ResolvedRelease> {
  if (ctx.app.source.type !== "github-releases") {
    throw new Error(`Expected github-releases source for ${ctx.app.slug}`);
  }
  const source = ctx.app.source;
  const fetchFn = ctx.fetchImpl ?? fetch;
  const maxPages = source.maxPages ?? ctx.site.github.maxPages;

  const tagRe = source.tagRegex ? new RegExp(source.tagRegex) : null;
  const assetRe = new RegExp(source.assetRegex);
  const excludeAssetRe = source.excludeAssetRegex
    ? new RegExp(source.excludeAssetRegex)
    : null;

  const headers: Record<string, string> = {
    "User-Agent": "obtainium-relay",
    Accept: "text/html",
  };

  const candidates: ResolvedRelease[] = [];
  const baseOrderTs = Date.now();
  let orderIdx = 0;

  for (let page = 1; page <= maxPages; page++) {
    const releasesPageUrl = `https://github.com/${source.repo}/releases?page=${page}`;
    const res = await fetchFn(releasesPageUrl, { headers });
    if (!res.ok) {
      throw new Error(
        `GitHub HTML releases error (${res.status} ${res.statusText}) fetching ${releasesPageUrl}`,
      );
    }

    const html = await res.text();
    const tagLinkRe = /href="[^"]*\/releases\/tag\/([^"/?#]+)"/g;
    const seenTags = new Set<string>();
    const pageTags: Array<{ tag: string; publishedAt: string }> = [];

    for (const match of html.matchAll(tagLinkRe)) {
      const rawTag = match[1];
      if (!rawTag) continue;
      const tag = decodeURIComponent(rawTag);
      if (seenTags.has(tag)) continue;
      seenTags.add(tag);

      const idx = match.index ?? 0;
      const nearby = html.slice(idx, idx + 3000);
      const timeMatch = /datetime="([^"]+)"/.exec(nearby);
      const publishedAt =
        timeMatch?.[1] ?? new Date(baseOrderTs - orderIdx * 1000).toISOString();
      orderIdx++;
      pageTags.push({ tag, publishedAt });
    }

    if (pageTags.length === 0) {
      break;
    }

    for (const { tag, publishedAt } of pageTags) {
      if (!source.includePrerelease && PRERELEASE_TAG_RE.test(tag)) {
        continue;
      }

      let version = tag.replace(/^v/i, "");
      if (tagRe) {
        const tagMatch = tagRe.exec(tag);
        if (!tagMatch) continue;
        version = tagMatch[source.versionGroup] ?? tagMatch[0] ?? version;
      }

      const assetsUrl = `https://github.com/${source.repo}/releases/expanded_assets/${encodeURIComponent(tag)}`;
      const assetsRes = await fetchFn(assetsUrl, { headers });
      if (!assetsRes.ok) {
        continue;
      }
      const assetsHtml = await assetsRes.text();
      const assetHrefRe = /href="(\/[^"]+\/releases\/download\/[^"]+)"/g;
      const seenAssetUrls = new Set<string>();
      const matchingAssets: ResolvedAsset[] = [];

      for (const assetMatch of assetsHtml.matchAll(assetHrefRe)) {
        const relHref = assetMatch[1];
        if (!relHref) continue;
        const downloadUrl = `https://github.com${relHref}`;
        if (seenAssetUrls.has(downloadUrl)) continue;
        seenAssetUrls.add(downloadUrl);

        const lastSeg = relHref.split("/").pop() ?? "";
        const name = decodeURIComponent(lastSeg.split("?")[0] ?? lastSeg);
        if (!name) continue;
        if (!assetRe.test(name)) continue;
        if (excludeAssetRe && excludeAssetRe.test(name)) continue;

        matchingAssets.push({
          name,
          downloadUrl,
          contentType: name.endsWith(".apk")
            ? "application/vnd.android.package-archive"
            : undefined,
        });
      }

      if (matchingAssets.length === 0) continue;

      candidates.push({
        version,
        tag,
        publishedAt,
        releaseUrl: `https://github.com/${source.repo}/releases/tag/${encodeURIComponent(tag)}`,
        assets: matchingAssets,
      });

      if (source.sortBy === "publishedAt") {
        break;
      }
    }

    if (candidates.length > 0 && source.sortBy === "publishedAt") {
      break;
    }
  }

  return sortAndPickBest(candidates, source.sortBy, ctx.app.slug, source.repo);
}

export async function resolveGitHubRelease(
  ctx: SourceContext,
): Promise<ResolvedRelease> {
  if (ctx.app.source.type !== "github-releases") {
    throw new Error(`Expected github-releases source for ${ctx.app.slug}`);
  }
  const source = ctx.app.source;
  const fetchFn = ctx.fetchImpl ?? fetch;
  const apiBase = ctx.site.github.apiBaseUrl.replace(/\/+$/, "");
  const maxPages = source.maxPages ?? ctx.site.github.maxPages;

  const tagRe = source.tagRegex ? new RegExp(source.tagRegex) : null;
  const nameRe = source.nameRegex ? new RegExp(source.nameRegex) : null;
  const assetRe = new RegExp(source.assetRegex);
  const excludeAssetRe = source.excludeAssetRegex
    ? new RegExp(source.excludeAssetRegex)
    : null;

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "obtainium-relay",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (ctx.githubToken) {
    headers.Authorization = `Bearer ${ctx.githubToken}`;
  }

  const candidates: ResolvedRelease[] = [];

  for (let page = 1; page <= maxPages; page++) {
    const url = `${apiBase}/repos/${source.repo}/releases?per_page=100&page=${page}`;
    const res = await fetchFn(url, { headers });
    if (res.status === 403 || res.status === 429) {
      return resolveGitHubReleaseFromHtml(ctx);
    }
    if (!res.ok) {
      const bodyText = await res.text().catch(() => "");
      throw new Error(
        `GitHub API error (${res.status} ${res.statusText}) fetching ${url}: ${bodyText.slice(0, 300)}`,
      );
    }

    const releases = (await res.json()) as GitHubRelease[];
    if (!Array.isArray(releases) || releases.length === 0) {
      break;
    }

    for (const rel of releases) {
      if (rel.draft) continue;
      if (rel.prerelease && !source.includePrerelease) continue;

      let version = rel.tag_name.replace(/^v/i, "");
      if (tagRe) {
        const match = tagRe.exec(rel.tag_name);
        if (!match) continue;
        version = match[source.versionGroup] ?? match[0] ?? version;
      }

      if (nameRe && !nameRe.test(rel.name ?? "")) {
        continue;
      }

      const matchingAssets: ResolvedAsset[] = [];
      for (const asset of rel.assets ?? []) {
        if (!assetRe.test(asset.name)) continue;
        if (excludeAssetRe && excludeAssetRe.test(asset.name)) continue;
        matchingAssets.push({
          name: asset.name,
          downloadUrl: asset.browser_download_url,
          size: asset.size,
          contentType: asset.content_type,
        });
      }

      if (matchingAssets.length === 0) continue;

      candidates.push({
        version,
        tag: rel.tag_name,
        publishedAt: rel.published_at ?? rel.created_at ?? new Date(0).toISOString(),
        releaseUrl: rel.html_url,
        releaseNotes: rel.body ?? undefined,
        assets: matchingAssets,
      });
    }

    if (releases.length < 100) {
      break;
    }
    if (candidates.length > 0 && source.sortBy === "publishedAt") {
      break;
    }
  }

  return sortAndPickBest(candidates, source.sortBy, ctx.app.slug, source.repo);
}

export function describeGitHubSource(app: AppConfig): string {
  if (app.source.type !== "github-releases") return "";
  return `https://github.com/${app.source.repo}`;
}
