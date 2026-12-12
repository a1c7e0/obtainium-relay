import path from "node:path";
import { loadAppConfigs, loadSiteConfig } from "./config/loader.js";
import { runBuildSite, runSync } from "./sync.js";

function parseArgs(argv: string[]): {
  command: string;
  app?: string;
  out?: string;
  dryRun: boolean;
} {
  const [command = "help", ...rest] = argv;
  let app: string | undefined;
  let out: string | undefined;
  let dryRun = false;

  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--app" && rest[i + 1]) {
      app = rest[++i];
    } else if (arg === "--out" && rest[i + 1]) {
      out = rest[++i];
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  return { command, app, out, dryRun };
}

function printUsage(): void {
  console.log(`obtainium-relay CLI

Usage:
  tsx src/cli.ts validate
  tsx src/cli.ts sync [--app <slug>] [--dry-run] [--out <dir>]
  tsx src/cli.ts build-site [--out <dir>]
`);
}

async function main(): Promise<void> {
  const rootDir = process.cwd();
  const parsed = parseArgs(process.argv.slice(2));

  switch (parsed.command) {
    case "validate": {
      const site = await loadSiteConfig(rootDir);
      const apps = await loadAppConfigs(rootDir, { includeDisabled: true });
      console.log(
        `Validated site "${site.site.title}" (mode: ${site.delivery.defaultMode}) and ${apps.length} app config(s):`,
      );
      for (const app of apps) {
        const status = app.enabled ? "enabled" : "disabled";
        console.log(
          `  - ${app.slug} (${app.app.id}, source=${app.source.type}, ${status})`,
        );
      }
      return;
    }

    case "sync": {
      const outDir = parsed.out ? path.resolve(rootDir, parsed.out) : undefined;
      const report = await runSync({
        rootDir,
        outDir,
        filterSlug: parsed.app,
        dryRun: parsed.dryRun,
      });
      console.log(
        `Sync complete: ${report.succeeded.length} succeeded, ${report.failed.length} failed.`,
      );
      if (report.failed.length > 0) {
        process.exitCode = 1;
      }
      return;
    }

    case "build-site": {
      const outDir = parsed.out ? path.resolve(rootDir, parsed.out) : undefined;
      const count = await runBuildSite({ rootDir, outDir });
      console.log(`Built static site for ${count} app(s).`);
      return;
    }

    case "help":
    case "--help":
    case "-h":
      printUsage();
      return;

    default:
      printUsage();
      throw new Error(`Unknown command: ${parsed.command}`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
