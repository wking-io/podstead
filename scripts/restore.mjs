import { join, resolve } from "node:path";
import { parseArgs as parseNodeArgs } from "node:util";
import { Effect, FileSystem, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Collaborator, Grant, Slug, Timestamp, createClient } from "../packages/sdk/dist/index.js";

const usage =
  "Usage: npm run restore -- <CONTROL_PLANE_URL> <BACKUP_DIR> [--dry-run] [--show <slug>]";

const DirectoryBackup = Schema.Struct({
  format: Schema.Literal(1),
  exportedAt: Schema.String,
  shows: Schema.Array(Schema.Struct({ slug: Slug, createdAt: Timestamp })),
  collaborators: Schema.NullOr(Schema.Array(Collaborator)),
  grants: Schema.NullOr(Schema.Array(Grant)),
});

function parseArgs(argv) {
  let parsed;

  try {
    parsed = parseNodeArgs({
      args: argv,
      allowPositionals: true,
      options: {
        "dry-run": { type: "boolean", default: false },
        show: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch {
    throw new Error(usage);
  }

  if (parsed.values.help || parsed.positionals.length !== 2) {
    throw new Error(usage);
  }

  if (parsed.values.show !== undefined && !parsed.values.show) {
    throw new Error(usage);
  }

  return {
    rawUrl: parsed.positionals[0],
    backupDir: parsed.positionals[1],
    dryRun: parsed.values["dry-run"] ?? false,
    showFilter: parsed.values.show ?? null,
  };
}

const accessToken = Effect.fn(function* (origin) {
  const child = yield* ChildProcess.make("cloudflared", ["access", "token", `-app=${origin}`], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
    forceKillAfter: 2000,
  });

  const [output, code] = yield* Effect.all(
    [child.stdout.pipe(Stream.decodeText(), Stream.mkString), child.exitCode],
    { concurrency: "unbounded" },
  );

  if (code !== 0) {
    return yield* Effect.fail(
      new Error("Sign in with cloudflared access login for this management host first."),
    );
  }

  return output.trim();
}, Effect.scoped);

const resolveHeaders = Effect.fn(function* (url) {
  const fs = yield* FileSystem.FileSystem;
  const headers = {};

  if (process.env.PODSTEAD_MCP_TOKEN_FILE) {
    const saved = yield* fs.readFileString(process.env.PODSTEAD_MCP_TOKEN_FILE);

    const credential = yield* Schema.decodeUnknownEffect(
      Schema.fromJsonString(Schema.Struct({ token: Schema.String.check(Schema.isMinLength(1)) })),
    )(saved);

    headers.Authorization = `Bearer ${credential.token}`;
  } else if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    headers["cf-access-token"] = yield* accessToken(url.origin).pipe(
      Effect.mapError((error) =>
        error.message.includes("cloudflared access login")
          ? error
          : new Error(
              "cloudflared is required for remote Access restores. Install cloudflared or set PODSTEAD_MCP_TOKEN_FILE.",
            ),
      ),
    );
  }

  return headers;
});

const readDirectoryMetadata = Effect.fn(function* (directory) {
  const fs = yield* FileSystem.FileSystem;
  const file = join(directory, "directory.json");

  if (!(yield* fs.exists(file))) {
    return null;
  }

  const raw = yield* fs.readFileString(file);

  return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(DirectoryBackup))(raw).pipe(
    Effect.mapError(() => new Error(`Invalid directory.json in ${directory}.`)),
  );
});

const discoverShowSlugs = Effect.fn(function* (directory, showFilter) {
  const fs = yield* FileSystem.FileSystem;

  if (showFilter) {
    const slug = yield* Schema.decodeUnknownEffect(Slug)(showFilter).pipe(
      Effect.mapError(() => new Error(`Invalid show slug: ${showFilter}`)),
    );

    const file = join(directory, `${slug}.ndjson`);

    if (!(yield* fs.exists(file))) {
      return yield* Effect.fail(new Error(`Backup file not found for show "${slug}": ${file}`));
    }

    return [slug];
  }

  const entries = yield* fs.readDirectory(directory);

  const slugs = entries
    .filter((name) => name.endsWith(".ndjson"))
    .map((name) => name.slice(0, -".ndjson".length))
    .sort();

  if (!slugs.length) {
    return yield* Effect.fail(new Error(`No show backup (*.ndjson) files found in ${directory}.`));
  }

  return slugs;
});

function summarizeCounts(counts) {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

const restoreShow = Effect.fn(function* (client, directory, slug, createdAt, dryRun) {
  const fs = yield* FileSystem.FileSystem;
  const ndjson = yield* fs.readFileString(join(directory, `${slug}.ndjson`));
  const input = createdAt ? { slug, ndjson, dryRun, createdAt } : { slug, ndjson, dryRun };

  const result = yield* client
    .call("restore_podcast", input)
    .pipe(Effect.mapError((error) => new Error(`Failed to restore "${slug}": ${error.message}`)));

  const total = summarizeCounts(result.counts);

  const feedStatus = result.feedRegenerated ? (dryRun ? "will regenerate" : "regenerated") : "none";

  const prefix = dryRun ? "[dry-run]" : "Restored";

  console.log(
    `${prefix} ${slug}: ${total} records, ${result.verifiedAssets.length} R2 assets verified, feed.xml ${feedStatus}`,
  );

  return result;
});

const restoreCollaborators = Effect.fn(function* (client, collaborators, restoredSlugs, dryRun) {
  const now = Date.now();
  const restoredSet = new Set(restoredSlugs);
  let activeCount = 0;

  for (const member of collaborators) {
    if (member.revokedAt || (member.expiresAt && Date.parse(member.expiresAt) <= now)) {
      continue;
    }

    const shows = member.shows.filter((slug) => restoredSet.has(slug));

    if (!shows.length) {
      continue;
    }

    activeCount++;

    if (dryRun) {
      console.log(`[dry-run] Would re-register collaborator ${member.email} (${shows.join(", ")})`);
      continue;
    }

    const added = yield* client
      .call("add_collaborator", {
        idempotencyKey: `restore-collaborator-${member.id}`,
        email: member.email,
        shows,
        capabilities: member.capabilities,
        expiresAt: member.expiresAt,
      })
      .pipe(
        Effect.map(() => "registered"),
        Effect.catch((error) => {
          if (Schema.is(Schema.Struct({ code: Schema.Literal("Conflict") }))(error)) {
            return Effect.succeed("already-registered");
          }

          return Effect.fail(
            new Error(`Failed to re-register collaborator ${member.email}: ${error.message}`),
          );
        }),
      );

    console.log(
      added === "registered"
        ? `Re-registered collaborator ${member.email} (${shows.join(", ")})`
        : `Collaborator ${member.email} already registered`,
    );
  }

  return activeCount;
});

const main = Effect.gen(function* () {
  const { rawUrl, backupDir, dryRun, showFilter } = yield* Effect.try({
    try: () => parseArgs(process.argv.slice(2)),
    catch: (error) => (error instanceof Error ? error : new Error(usage)),
  });

  const fs = yield* FileSystem.FileSystem;

  const url = yield* Effect.try({
    try: () => new URL(rawUrl),
    catch: () => new Error(`Invalid URL: ${rawUrl}\n${usage}`),
  });

  const directory = resolve(backupDir);

  if (!(yield* fs.exists(directory))) {
    return yield* Effect.fail(new Error(`Backup directory not found: ${directory}`));
  }

  const headers = yield* resolveHeaders(url);
  const client = createClient({ url: url.href, headers });
  const directoryMeta = yield* readDirectoryMetadata(directory);
  const slugs = yield* discoverShowSlugs(directory, showFilter);
  const createdAtBySlug = new Map((directoryMeta?.shows ?? []).map((s) => [s.slug, s.createdAt]));

  for (const slug of slugs) {
    yield* restoreShow(client, directory, slug, createdAtBySlug.get(slug), dryRun);
  }

  if (directoryMeta?.collaborators?.length) {
    yield* restoreCollaborators(client, directoryMeta.collaborators, slugs, dryRun);
  }

  console.log(
    "Note: Grant secrets and OAuth tokens are excluded from backups. Collaborators and agents must re-authorize.",
  );

  console.log(
    dryRun
      ? `Dry run complete for ${slugs.length} show(s). No data was modified.`
      : `Restore complete for ${slugs.length} show(s).`,
  );
});

NodeRuntime.runMain(
  main.pipe(
    Effect.provide(NodeServices.layer),
    Effect.match({
      onSuccess: () => {},
      onFailure: (error) => {
        console.error(error.message);
        process.exitCode = error.message.includes("Usage:") ? 2 : 1;
      },
    }),
  ),
);
