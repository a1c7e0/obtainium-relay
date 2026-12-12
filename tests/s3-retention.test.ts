import {
  DeleteObjectsCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { describe, expect, it } from "vitest";
import {
  buildObjectKey,
  enforceS3Retention,
  mirrorAssetsToS3,
  type S3MirrorConfig,
} from "../src/delivery/s3.js";

interface StoredObj {
  body: Uint8Array;
  lastModified: Date;
}

function createFakeS3Client(initial: Record<string, StoredObj> = {}) {
  const store = new Map<string, StoredObj>(Object.entries(initial));
  const commands: string[] = [];

  const client = {
    send: async (cmd: unknown) => {
      if (cmd instanceof HeadObjectCommand) {
        commands.push(`HeadObject:${cmd.input.Key}`);
        const item = store.get(cmd.input.Key ?? "");
        if (!item) {
          const err = new Error("NotFound") as Error & {
            name: string;
            $metadata: { httpStatusCode: number };
          };
          err.name = "NotFound";
          err.$metadata = { httpStatusCode: 404 };
          throw err;
        }
        return { ContentLength: item.body.byteLength };
      }

      if (cmd instanceof PutObjectCommand) {
        commands.push(`PutObject:${cmd.input.Key}`);
        const body =
          cmd.input.Body instanceof Uint8Array
            ? cmd.input.Body
            : new Uint8Array();
        store.set(cmd.input.Key ?? "", {
          body,
          lastModified: new Date(),
        });
        return {};
      }

      if (cmd instanceof ListObjectsV2Command) {
        commands.push(`ListObjectsV2:${cmd.input.Prefix}`);
        const prefix = cmd.input.Prefix ?? "";
        const matching = [...store.entries()]
          .filter(([k]) => k.startsWith(prefix))
          .sort(([a], [b]) => a.localeCompare(b));

        // Simulate pagination with page size 2 when ContinuationToken is tested
        const startIdx = cmd.input.ContinuationToken
          ? Number.parseInt(cmd.input.ContinuationToken, 10)
          : 0;
        const pageSize = 2;
        const slice = matching.slice(startIdx, startIdx + pageSize);
        const nextIdx = startIdx + pageSize;

        return {
          Contents: slice.map(([Key, val]) => ({
            Key,
            Size: val.body.byteLength,
            LastModified: val.lastModified,
          })),
          IsTruncated: nextIdx < matching.length,
          NextContinuationToken:
            nextIdx < matching.length ? String(nextIdx) : undefined,
        };
      }

      if (cmd instanceof DeleteObjectsCommand) {
        const keys = (cmd.input.Delete?.Objects ?? []).map((o) => o.Key ?? "");
        commands.push(`DeleteObjects:${keys.join(",")}`);
        for (const k of keys) {
          store.delete(k);
        }
        return {};
      }

      throw new Error(`Unexpected command: ${String(cmd)}`);
    },
  } as unknown as S3Client;

  return { client, store, commands };
}

const MIRROR_CONFIG: S3MirrorConfig = {
  bucket: "my-bucket",
  region: "auto",
  publicBaseUrl: "https://cdn.example.com",
  keyPrefix: "apps",
  forcePathStyle: false,
};

describe("S3 mirror and retention", () => {
  it("skips upload when HeadObject matches size and uploads missing files", async () => {
    const existingKey = buildObjectKey(
      "apps",
      "ente-photos",
      "1.3.71",
      "existing.apk",
    );
    const { client, store, commands } = createFakeS3Client({
      [existingKey]: {
        body: new Uint8Array([1, 2, 3, 4]),
        lastModified: new Date("2026-12-01T00:00:00Z"),
      },
    });

    const mockFetch: typeof fetch = async () =>
      new Response(new Uint8Array([9, 8, 7]), { status: 200 });

    const { results, protectedKeys } = await mirrorAssetsToS3({
      client,
      config: MIRROR_CONFIG,
      slug: "ente-photos",
      version: "1.3.71",
      assets: [
        {
          name: "existing.apk",
          downloadUrl: "https://github.com/a/b/existing.apk",
          size: 4,
        },
        {
          name: "new.apk",
          downloadUrl: "https://github.com/a/b/new.apk",
          size: 3,
        },
      ],
      fetchImpl: mockFetch,
    });

    expect(results[0]?.skipped).toBe(true);
    expect(results[0]?.publicUrl).toBe(
      "https://cdn.example.com/apps/ente-photos/1.3.71/existing.apk",
    );
    expect(results[1]?.skipped).toBe(false);
    expect(protectedKeys).toHaveLength(2);
    expect(store.has("apps/ente-photos/1.3.71/new.apk")).toBe(true);
    expect(commands).not.toContain(`PutObject:${existingKey}`);
    expect(commands).toContain("PutObject:apps/ente-photos/1.3.71/new.apk");
  });

  it("enforces maxFiles retention across paginated listing and never deletes protectedKeys", async () => {
    const { client, store } = createFakeS3Client({
      "apps/ente-photos/1.3.67/app.apk": {
        body: new Uint8Array([1]),
        lastModified: new Date("2026-12-01T00:00:00Z"),
      },
      "apps/ente-photos/1.3.68/app.apk": {
        body: new Uint8Array([1]),
        lastModified: new Date("2026-12-02T00:00:00Z"),
      },
      "apps/ente-photos/1.3.69/app.apk": {
        body: new Uint8Array([1]),
        lastModified: new Date("2026-12-03T00:00:00Z"),
      },
      "apps/ente-photos/1.3.70/app.apk": {
        body: new Uint8Array([1]),
        lastModified: new Date("2026-12-04T00:00:00Z"),
      },
      // Suppose current release has an older timestamp for some reason, it is still protected
      "apps/ente-photos/1.3.71/app.apk": {
        body: new Uint8Array([1]),
        lastModified: new Date("2026-11-01T00:00:00Z"),
      },
      // Unrelated app prefix should never be touched
      "apps/ente-auth/4.0.0/auth.apk": {
        body: new Uint8Array([1]),
        lastModified: new Date("2026-11-01T00:00:00Z"),
      },
    });

    const result = await enforceS3Retention({
      client,
      bucket: "my-bucket",
      prefix: "apps/ente-photos",
      maxFiles: 3,
      protectedKeys: ["apps/ente-photos/1.3.71/app.apk"],
    });

    expect(result.totalFound).toBe(5);
    expect(result.keptKeys).toEqual([
      "apps/ente-photos/1.3.71/app.apk",
      "apps/ente-photos/1.3.70/app.apk",
      "apps/ente-photos/1.3.69/app.apk",
    ]);
    expect(result.deletedKeys).toEqual([
      "apps/ente-photos/1.3.68/app.apk",
      "apps/ente-photos/1.3.67/app.apk",
    ]);
    expect(store.has("apps/ente-photos/1.3.67/app.apk")).toBe(false);
    expect(store.has("apps/ente-photos/1.3.68/app.apk")).toBe(false);
    expect(store.has("apps/ente-photos/1.3.71/app.apk")).toBe(true);
    expect(store.has("apps/ente-auth/4.0.0/auth.apk")).toBe(true);
  });

  it("does not upload or delete objects during dryRun", async () => {
    const { client, store, commands } = createFakeS3Client({
      "apps/ente-photos/1.3.69/app.apk": {
        body: new Uint8Array([1]),
        lastModified: new Date("2026-12-01T00:00:00Z"),
      },
      "apps/ente-photos/1.3.70/app.apk": {
        body: new Uint8Array([1]),
        lastModified: new Date("2026-12-02T00:00:00Z"),
      },
    });

    const { results, protectedKeys } = await mirrorAssetsToS3({
      client,
      config: MIRROR_CONFIG,
      slug: "ente-photos",
      version: "1.3.71",
      assets: [
        {
          name: "app.apk",
          downloadUrl: "https://github.com/a/b/app.apk",
        },
      ],
      dryRun: true,
    });

    expect(results[0]?.skipped).toBe(true);
    expect(store.has("apps/ente-photos/1.3.71/app.apk")).toBe(false);

    const retention = await enforceS3Retention({
      client,
      bucket: "my-bucket",
      prefix: "apps/ente-photos",
      maxFiles: 2,
      protectedKeys,
      dryRun: true,
    });

    expect(retention.deletedKeys).toEqual(["apps/ente-photos/1.3.69/app.apk"]);
    expect(store.has("apps/ente-photos/1.3.69/app.apk")).toBe(true);
    expect(commands.some((c) => c.startsWith("PutObject:"))).toBe(false);
    expect(commands.some((c) => c.startsWith("DeleteObjects:"))).toBe(false);
  });
});
