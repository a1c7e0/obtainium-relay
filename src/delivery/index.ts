import type { S3Client } from "@aws-sdk/client-s3";
import type { AppConfig, SiteConfig } from "../config/schema.js";
import type { ResolvedAsset, ResolvedRelease } from "../sources/types.js";
import { rewriteWithProxy } from "./proxy.js";
import {
  createS3Client,
  enforceS3Retention,
  mirrorAssetsToS3,
  resolveS3MirrorConfig,
  type RetentionResult,
} from "./s3.js";

export interface DeliveredAsset extends ResolvedAsset {
  originalUrl: string;
  deliveredUrl: string;
  mirrored?: boolean;
  skippedUpload?: boolean;
}

export interface DeliveredRelease extends Omit<ResolvedRelease, "assets"> {
  deliveryMode: "proxy" | "mirror";
  assets: DeliveredAsset[];
  retention?: RetentionResult;
}

export async function deliverRelease(params: {
  app: AppConfig;
  site: SiteConfig;
  release: ResolvedRelease;
  dryRun?: boolean;
  s3Client?: S3Client;
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
}): Promise<DeliveredRelease> {
  const { app, site, release, dryRun = false, s3Client, fetchImpl, env } = params;
  const mode = app.delivery?.mode ?? site.delivery.defaultMode;

  if (mode === "proxy") {
    const template = app.delivery?.proxyTemplate ?? site.delivery.proxy.template;
    return {
      ...release,
      deliveryMode: "proxy",
      assets: release.assets.map((asset) => ({
        ...asset,
        originalUrl: asset.downloadUrl,
        deliveredUrl: rewriteWithProxy(asset.downloadUrl, template),
      })),
    };
  }

  const s3Config = resolveS3MirrorConfig(site, env);
  const client = s3Client ?? createS3Client(s3Config);

  const { results, protectedKeys } = await mirrorAssetsToS3({
    client,
    config: s3Config,
    slug: app.slug,
    version: release.version,
    assets: release.assets,
    dryRun,
    fetchImpl,
  });

  const maxFiles =
    app.delivery?.retention?.maxFiles ?? site.delivery.mirror.retention.maxFiles;
  const appPrefix = [s3Config.keyPrefix, app.slug].filter(Boolean).join("/");

  const retention = await enforceS3Retention({
    client,
    bucket: s3Config.bucket,
    prefix: appPrefix,
    maxFiles,
    protectedKeys,
    dryRun,
  });

  return {
    ...release,
    deliveryMode: "mirror",
    assets: results.map((r) => ({
      ...r.asset,
      originalUrl: r.asset.downloadUrl,
      deliveredUrl: r.publicUrl,
      mirrored: true,
      skippedUpload: r.skipped,
    })),
    retention,
  };
}
