import { resolveCustomRelease } from "./custom.js";
import { resolveGitHubRelease } from "./github.js";
import type { ResolvedRelease, SourceContext } from "./types.js";

export type { ResolvedAsset, ResolvedRelease, SourceContext } from "./types.js";

export async function resolveRelease(
  ctx: SourceContext,
): Promise<ResolvedRelease> {
  switch (ctx.app.source.type) {
    case "github-releases":
      return resolveGitHubRelease(ctx);
    case "custom":
      return resolveCustomRelease(ctx);
  }
}
