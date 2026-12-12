import {
  DeleteObjectsCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type _Object,
} from "@aws-sdk/client-s3";
import type { SiteConfig } from "../config/schema.js";
import type { ResolvedAsset } from "../sources/types.js";

export interface S3MirrorConfig {
  bucket: string;
  endpoint?: string;
  region: string;
  publicBaseUrl: string;
  keyPrefix: string;
  forcePathStyle: boolean;
  accessKeyId?: string;
  secretAccessKey?: string;
}

export interface MirrorAssetResult {
  asset: ResolvedAsset;
  key: string;
  publicUrl: string;
  skipped: boolean;
}

export interface RetentionResult {
  totalFound: number;
  keptKeys: string[];
  deletedKeys: string[];
}

export function resolveS3MirrorConfig(
  site: SiteConfig,
  env: Record<string, string | undefined> = process.env,
): S3MirrorConfig {
  const mirror = site.delivery.mirror;
  const bucket = mirror.bucket?.trim();
  const publicBaseUrl = mirror.publicBaseUrl?.trim();
  if (!bucket) {
    throw new Error(
      "S3 mirror mode requires delivery.mirror.bucket (or S3_BUCKET env var)",
    );
  }
  if (!publicBaseUrl) {
    throw new Error(
      "S3 mirror mode requires delivery.mirror.publicBaseUrl (or S3_PUBLIC_BASE_URL env var)",
    );
  }

  return {
    bucket,
    endpoint: mirror.endpoint?.trim() || undefined,
    region: mirror.region || "auto",
    publicBaseUrl: publicBaseUrl.replace(/\/+$/, ""),
    keyPrefix: mirror.keyPrefix.replace(/^\/+|\/+$/g, ""),
    forcePathStyle: mirror.forcePathStyle,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  };
}

export function createS3Client(config: S3MirrorConfig): S3Client {
  const credentials =
    config.accessKeyId && config.secretAccessKey
      ? {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        }
      : undefined;

  return new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
    credentials,
  });
}

function sanitizeSegment(segment: string): string {
  return segment
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_");
}

export function buildObjectKey(
  keyPrefix: string,
  slug: string,
  version: string,
  assetName: string,
): string {
  const parts = [
    keyPrefix.replace(/^\/+|\/+$/g, ""),
    sanitizeSegment(slug),
    sanitizeSegment(version),
    sanitizeSegment(assetName),
  ].filter(Boolean);
  return parts.join("/");
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
  return (
    e.name === "NotFound" ||
    e.name === "NoSuchKey" ||
    e.$metadata?.httpStatusCode === 404
  );
}

export async function mirrorAssetsToS3(params: {
  client: S3Client;
  config: S3MirrorConfig;
  slug: string;
  version: string;
  assets: ResolvedAsset[];
  dryRun?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{
  results: MirrorAssetResult[];
  protectedKeys: string[];
}> {
  const { client, config, slug, version, assets, dryRun = false } = params;
  const fetchFn = params.fetchImpl ?? fetch;
  const results: MirrorAssetResult[] = [];
  const protectedKeys: string[] = [];

  for (const asset of assets) {
    const key = buildObjectKey(config.keyPrefix, slug, version, asset.name);
    const publicUrl = `${config.publicBaseUrl}/${key}`;
    protectedKeys.push(key);

    let alreadyExists = false;
    try {
      const head = await client.send(
        new HeadObjectCommand({
          Bucket: config.bucket,
          Key: key,
        }),
      );
      if (
        asset.size === undefined ||
        head.ContentLength === undefined ||
        head.ContentLength === asset.size
      ) {
        alreadyExists = true;
      }
    } catch (err) {
      if (!isNotFoundError(err)) {
        throw err;
      }
    }

    if (alreadyExists) {
      results.push({ asset, key, publicUrl, skipped: true });
      continue;
    }

    if (!dryRun) {
      const res = await fetchFn(asset.downloadUrl, {
        headers: { "User-Agent": "obtainium-relay" },
      });
      if (!res.ok) {
        throw new Error(
          `Failed to download asset ${asset.downloadUrl}: ${res.status} ${res.statusText}`,
        );
      }
      const buffer = new Uint8Array(await res.arrayBuffer());
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: buffer,
          ContentType:
            asset.contentType || "application/vnd.android.package-archive",
          ContentLength: buffer.byteLength,
        }),
      );
    }

    results.push({ asset, key, publicUrl, skipped: dryRun });
  }

  return { results, protectedKeys };
}

/**
 * Enforces retention under `<keyPrefix>/<slug>/`:
 * Keeps all `protectedKeys` (current release assets) plus the newest
 * non-protected objects up to `maxFiles` total files.
 * Any objects at or beyond the `maxFiles` limit are deleted (oldest first).
 */
export async function enforceS3Retention(params: {
  client: S3Client;
  bucket: string;
  prefix: string;
  maxFiles: number;
  protectedKeys?: string[];
  dryRun?: boolean;
}): Promise<RetentionResult> {
  const {
    client,
    bucket,
    prefix,
    maxFiles,
    protectedKeys = [],
    dryRun = false,
  } = params;

  const normalizedPrefix = prefix.endsWith("/") ? prefix : `${prefix}/`;
  const allObjects: _Object[] = [];
  let continuationToken: string | undefined;

  do {
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: normalizedPrefix,
        ContinuationToken: continuationToken,
      }),
    );
    if (page.Contents) {
      for (const obj of page.Contents) {
        if (obj.Key) {
          allObjects.push(obj);
        }
      }
    }
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (continuationToken);

  // Sort newest first by LastModified, tie-breaking by Key descending.
  allObjects.sort((a, b) => {
    const timeA = a.LastModified ? a.LastModified.getTime() : 0;
    const timeB = b.LastModified ? b.LastModified.getTime() : 0;
    if (timeB !== timeA) return timeB - timeA;
    return (b.Key ?? "").localeCompare(a.Key ?? "");
  });

  const protectedSet = new Set(protectedKeys);
  const keptKeys: string[] = [];
  const deletedKeys: string[] = [];

  for (const key of protectedSet) {
    if (allObjects.some((obj) => obj.Key === key)) {
      keptKeys.push(key);
    }
  }

  // Note: If dryRun uploaded nothing new, protectedKeys that aren't in bucket yet
  // still represent files that will exist; reserve slots for them or keep existing
  // objects up to maxFiles - pendingProtectedCount.
  const missingProtectedCount = [...protectedSet].filter(
    (k) => !allObjects.some((obj) => obj.Key === k),
  ).length;
  const effectiveMaxExisting = Math.max(0, maxFiles - missingProtectedCount);

  for (const obj of allObjects) {
    const key = obj.Key!;
    if (protectedSet.has(key)) {
      continue;
    }
    if (keptKeys.length < effectiveMaxExisting) {
      keptKeys.push(key);
    } else {
      deletedKeys.push(key);
    }
  }

  if (!dryRun && deletedKeys.length > 0) {
    for (let i = 0; i < deletedKeys.length; i += 1000) {
      const batch = deletedKeys.slice(i, i + 1000);
      await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: {
            Objects: batch.map((Key) => ({ Key })),
            Quiet: true,
          },
        }),
      );
    }
  }

  return {
    totalFound: allObjects.length,
    keptKeys,
    deletedKeys,
  };
}
