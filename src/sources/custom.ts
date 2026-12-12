import path from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import type { ResolvedRelease, SourceContext } from "./types.js";

const ResolvedAssetSchema = z.object({
  name: z.string().min(1),
  downloadUrl: z.string().url(),
  size: z.number().nonnegative().optional(),
  contentType: z.string().optional(),
});

const ResolvedReleaseSchema = z.object({
  version: z.string().min(1),
  tag: z.string().min(1),
  publishedAt: z.string().min(1),
  releaseUrl: z.string().url().optional(),
  releaseNotes: z.string().optional(),
  assets: z.array(ResolvedAssetSchema).min(1),
});

export async function resolveCustomRelease(
  ctx: SourceContext,
): Promise<ResolvedRelease> {
  if (ctx.app.source.type !== "custom") {
    throw new Error(`Expected custom source for ${ctx.app.slug}`);
  }

  const adapterPath = path.resolve(ctx.rootDir, ctx.app.source.adapter);
  const rootResolved = path.resolve(ctx.rootDir);
  if (
    adapterPath !== rootResolved &&
    !adapterPath.startsWith(rootResolved + path.sep)
  ) {
    throw new Error(
      `Custom adapter path "${ctx.app.source.adapter}" must reside inside project root`,
    );
  }

  const mod = (await import(pathToFileURL(adapterPath).href)) as {
    resolveRelease?: unknown;
  };
  if (typeof mod.resolveRelease !== "function") {
    throw new Error(
      `Custom adapter "${ctx.app.source.adapter}" must export a resolveRelease(ctx) function`,
    );
  }

  const rawResult = await (
    mod.resolveRelease as (ctx: SourceContext) => Promise<unknown>
  )(ctx);

  const parsed = ResolvedReleaseSchema.safeParse(rawResult);
  if (!parsed.success) {
    throw new Error(
      `Custom adapter "${ctx.app.source.adapter}" returned invalid release data:\n${parsed.error.issues
        .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
        .join("\n")}`,
    );
  }

  return parsed.data;
}
