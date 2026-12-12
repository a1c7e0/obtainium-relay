import { z } from "zod";

const REGEX_VALIDATOR = (pattern: string, ctx: z.RefinementCtx): void => {
  try {
    new RegExp(pattern);
  } catch (err) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Invalid regular expression "${pattern}": ${err instanceof Error ? err.message : String(err)}`,
    });
  }
};

const regexString = z.string().min(1).superRefine(REGEX_VALIDATOR);

export const SiteConfigSchema = z.object({
  site: z.object({
    title: z.string().min(1),
    description: z.string().optional(),
    baseUrl: z.string().min(1).url("site.baseUrl must be a valid URL"),
  }),
  delivery: z.object({
    defaultMode: z.enum(["proxy", "mirror"]),
    proxy: z.object({
      template: z.string().min(1),
    }),
    mirror: z.object({
      bucket: z.string().optional(),
      endpoint: z.string().optional(),
      region: z.string().default("auto"),
      publicBaseUrl: z.string().optional(),
      keyPrefix: z.string().min(1).default("apps"),
      forcePathStyle: z.boolean().default(false),
      retention: z
        .object({
          maxFiles: z.number().int().min(1).default(5),
        })
        .default({ maxFiles: 5 }),
    }),
  }),
  github: z
    .object({
      apiBaseUrl: z.string().url().default("https://api.github.com"),
      maxPages: z.number().int().min(1).max(20).default(5),
    })
    .default({
      apiBaseUrl: "https://api.github.com",
      maxPages: 5,
    }),
});

export type SiteConfig = z.infer<typeof SiteConfigSchema>;

export const GitHubReleasesSourceSchema = z.object({
  type: z.literal("github-releases"),
  repo: z
    .string()
    .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "repo must be in owner/repo format"),
  tagRegex: regexString.optional(),
  versionGroup: z.number().int().min(0).default(1),
  nameRegex: regexString.optional(),
  assetRegex: regexString.default("\\.apk$"),
  excludeAssetRegex: regexString.optional(),
  includePrerelease: z.boolean().default(false),
  sortBy: z.enum(["publishedAt", "semver"]).default("publishedAt"),
  maxPages: z.number().int().min(1).max(20).optional(),
});

export const CustomSourceSchema = z.object({
  type: z.literal("custom"),
  adapter: z.string().min(1),
  options: z.record(z.unknown()).optional(),
});

export const AppSourceSchema = z.discriminatedUnion("type", [
  GitHubReleasesSourceSchema,
  CustomSourceSchema,
]);

export const AppConfigInputSchema = z.object({
  slug: z
    .string()
    .regex(/^[a-z0-9-]+$/, "slug must contain only lowercase letters, numbers, and hyphens")
    .optional(),
  enabled: z.boolean().default(true),
  app: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    author: z.string().min(1),
    description: z.string().optional(),
    categories: z.array(z.string().min(1)).optional(),
  }),
  source: AppSourceSchema,
  delivery: z
    .object({
      mode: z.enum(["proxy", "mirror"]).optional(),
      proxyTemplate: z.string().min(1).optional(),
      retention: z
        .object({
          maxFiles: z.number().int().min(1).optional(),
        })
        .optional(),
    })
    .optional(),
  obtainium: z
    .object({
      autoApkFilterByArch: z.boolean().default(true),
      apkFilterRegEx: regexString.optional(),
      preferredApkIndex: z.number().int().min(0).default(0),
    })
    .optional(),
});

export type AppConfigInput = z.infer<typeof AppConfigInputSchema>;

export interface AppConfig extends Omit<AppConfigInput, "slug"> {
  slug: string;
}
