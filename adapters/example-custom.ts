import type { ResolvedRelease, SourceContext } from "../src/sources/types.js";

/**
 * Reference custom adapter for repositories or release feeds that cannot be
 * expressed with the declarative `github-releases` configuration.
 *
 * Contract: export `async function resolveRelease(ctx: SourceContext): Promise<ResolvedRelease>`.
 */
export async function resolveRelease(
  ctx: SourceContext,
): Promise<ResolvedRelease> {
  const options =
    ctx.app.source.type === "custom" ? (ctx.app.source.options ?? {}) : {};
  const feedUrl =
    typeof options.feedUrl === "string"
      ? options.feedUrl
      : "https://example.com/releases.json";

  const fetchFn = ctx.fetchImpl ?? fetch;
  const res = await fetchFn(feedUrl, {
    headers: { "User-Agent": "obtainium-relay" },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${feedUrl}: ${res.status}`);
  }

  const payload = (await res.json()) as {
    version: string;
    tag?: string;
    publishedAt?: string;
    releaseUrl?: string;
    assets: Array<{ name: string; url: string; size?: number }>;
  };

  return {
    version: payload.version,
    tag: payload.tag ?? `v${payload.version}`,
    publishedAt: payload.publishedAt ?? new Date().toISOString(),
    releaseUrl: payload.releaseUrl,
    assets: payload.assets.map((asset) => ({
      name: asset.name,
      downloadUrl: asset.url,
      size: asset.size,
      contentType: "application/vnd.android.package-archive",
    })),
  };
}
