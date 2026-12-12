import type { AppConfig, SiteConfig } from "../config/schema.js";

export interface ResolvedAsset {
  name: string;
  downloadUrl: string;
  size?: number;
  contentType?: string;
}

export interface ResolvedRelease {
  version: string;
  tag: string;
  publishedAt: string;
  releaseUrl?: string;
  releaseNotes?: string;
  assets: ResolvedAsset[];
}

export interface SourceContext {
  app: AppConfig;
  site: SiteConfig;
  rootDir: string;
  fetchImpl?: typeof fetch;
  githubToken?: string;
}

export type CustomAdapterResolver = (
  ctx: SourceContext,
) => Promise<ResolvedRelease>;
