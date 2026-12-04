import { createHash, randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { Console, Effect, FileSystem, Schema, Stream } from "effect";
import { Collaborator, Grant, Slug, Timestamp, createClient } from "../../sdk/src/index";
import type { DomainError, Output } from "../../sdk/src/index";
import { LocalError } from "./errors";

export type BackupConnection = {
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
};

type Client = ReturnType<typeof createClient>;

type ShowSummary = typeof ShowEntry.Type;

const ShowEntry = Schema.Struct({ slug: Slug, createdAt: Timestamp });

const DirectoryBackup = Schema.Struct({
  format: Schema.Literal(1),
  exportedAt: Schema.String,
  shows: Schema.Array(ShowEntry),
  collaborators: Schema.NullOr(Schema.Array(Collaborator)),
  grants: Schema.NullOr(Schema.Array(Grant)),
});

const backupError = (operation: string, message: string, code?: string) =>
  new LocalError(code ? { operation, message, code } : { operation, message });

export const mediaNote =
  "This backup holds metadata only. Copy both R2 buckets separately, keeping object keys and HTTP metadata.";

const reauthorizeNote =
  "Grant secrets and OAuth tokens are not in backups. Collaborators and agents must sign in again.";

const decodeSlug = (value: string) =>
  Schema.decodeUnknownEffect(Slug)(value).pipe(
    Effect.mapError(() => backupError("backup", `Invalid show slug: ${value}`, "Validation")),
  );

const assertNotExists = Effect.fn(function* (target: string) {
  const fs = yield* FileSystem.FileSystem;

  if (yield* fs.exists(target)) {
    return yield* Effect.fail(
      backupError("backup", `Refusing to overwrite existing backup file: ${target}`, "Conflict"),
    );
  }
});

const writeExclusive = Effect.fn(function* (
  directory: string,
  name: string,
  write: (temporary: string) => Effect.Effect<void, unknown, FileSystem.FileSystem>,
) {
  const fs = yield* FileSystem.FileSystem;
  const target = join(directory, name);
  yield* assertNotExists(target);
  yield* Effect.scoped(
    Effect.gen(function* () {
      const staging = yield* fs.makeTempDirectoryScoped({ directory, prefix: ".partial-" });
      const temporary = join(staging, name);
      yield* write(temporary);
      yield* fs
        .link(temporary, target)
        .pipe(
          Effect.mapError(() =>
            backupError(
              "backup",
              `Refusing to overwrite existing backup file: ${target}`,
              "Conflict",
            ),
          ),
        );
    }),
  );

  return target;
});

const listShows = Effect.fn(function* (client: Client) {
  const shows: Array<ShowSummary> = [];
  let after = "";

  do {
    const page = yield* client.call("list_podcasts", { after });
    shows.push(...page.items.map(({ slug, createdAt }) => ({ slug, createdAt })));
    after = page.next ?? "";
  } while (after);

  return shows;
});

const optionalOwnerList = <A>(effect: Effect.Effect<A, DomainError>) =>
  effect.pipe(
    Effect.catch((error) =>
      error.code === "Forbidden" ? Effect.succeed(null) : Effect.fail(error),
    ),
  );

const exportShow = Effect.fn(function* (client: Client, directory: string, slug: string) {
  const fs = yield* FileSystem.FileSystem;
  let records = 0;

  const file = yield* writeExclusive(directory, `${slug}.ndjson`, (temporary) =>
    Effect.gen(function* () {
      yield* fs.writeFileString(temporary, JSON.stringify({ format: 3, slug }) + "\n", {
        mode: 0o600,
        flag: "wx",
      });
      let cursor: number | null = 0;
      let version: string | undefined;

      while (cursor !== null) {
        const page: Output<"export_metadata"> = yield* client.call(
          "export_metadata",
          version ? { slug, after: cursor, version } : { slug, after: cursor },
        );

        version = page.version;
        records += page.records.length;
        yield* fs.writeFileString(
          temporary,
          page.records.map((record) => JSON.stringify(record) + "\n").join(""),
          { flag: "a" },
        );
        cursor = page.next;
      }

      yield* client.call(
        "export_metadata",
        version ? { slug, after: 0, version } : { slug, after: 0 },
      );
    }),
  );

  yield* Console.error(`Exported ${slug}`);

  return { slug, file, records };
});

const selectShows = Effect.fn(function* (shows: ReadonlyArray<ShowSummary>, show?: string) {
  if (!show) {
    return shows;
  }

  const slug = yield* decodeSlug(show);
  const selected = shows.filter((entry) => entry.slug === slug);

  if (!selected.length) {
    return yield* Effect.fail(
      backupError(
        "backup",
        `No podcast at the address "${slug}" on this installation.`,
        "NotFound",
      ),
    );
  }

  return selected;
});

export const backupMetadata = Effect.fn(function* (
  connection: BackupConnection,
  options: { readonly out?: string; readonly show?: string },
) {
  const fs = yield* FileSystem.FileSystem;
  const client = createClient(connection);

  const directory = options.out
    ? resolve(options.out)
    : resolve("backups", new Date().toISOString().replaceAll(/[:.]/g, "-"));

  yield* fs.makeDirectory(directory, { recursive: true, mode: 0o700 });
  yield* assertNotExists(join(directory, "directory.json"));
  const shows = yield* selectShows(yield* listShows(client), options.show);
  const exported = [];

  for (const { slug } of shows) {
    exported.push(yield* exportShow(client, directory, slug));
  }

  const collaborators = yield* optionalOwnerList(client.call("list_collaborators", {}));
  const grants = yield* optionalOwnerList(client.call("list_grants", {}));

  const directoryFile = yield* writeExclusive(directory, "directory.json", (temporary) =>
    fs.writeFileString(
      temporary,
      JSON.stringify(
        { format: 1, exportedAt: new Date().toISOString(), shows, collaborators, grants },
        null,
        2,
      ) + "\n",
      { mode: 0o600, flag: "wx" },
    ),
  );

  yield* Console.error("Exported directory.json");

  return {
    directory,
    shows: exported,
    directoryFile,
    collaborators: collaborators === null || grants === null ? "skipped" : "saved",
    note: mediaNote,
  } as const;
});

const readDirectoryBackup = Effect.fn(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const file = join(directory, "directory.json");

  if (!(yield* fs.exists(file))) {
    return null;
  }

  return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(DirectoryBackup))(
    yield* fs.readFileString(file),
  ).pipe(
    Effect.mapError(() =>
      backupError("restore", `Invalid directory.json in ${directory}.`, "Validation"),
    ),
  );
});

const backupSlugs = Effect.fn(function* (
  directory: string,
  saved: typeof DirectoryBackup.Type | null,
  show?: string,
) {
  const fs = yield* FileSystem.FileSystem;

  if (show) {
    const slug = yield* decodeSlug(show);
    const file = join(directory, `${slug}.ndjson`);

    if (!(yield* fs.exists(file))) {
      return yield* Effect.fail(
        backupError("restore", `No backup file for "${slug}": ${file}`, "NotFound"),
      );
    }

    return [slug];
  }

  if (saved) {
    const slugs = saved.shows.map((entry) => entry.slug);

    for (const slug of slugs) {
      const file = join(directory, `${slug}.ndjson`);

      const stat = yield* fs
        .stat(file)
        .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(null)));

      if (stat?.type !== "File") {
        return yield* Effect.fail(
          backupError(
            "restore",
            `Missing show backup listed in directory.json: ${file}`,
            "NotFound",
          ),
        );
      }
    }

    return slugs;
  }

  const slugs = (yield* fs.readDirectory(directory))
    .filter((name) => name.endsWith(".ndjson"))
    .map((name) => name.slice(0, -".ndjson".length))
    .sort();

  if (!slugs.length) {
    return yield* Effect.fail(
      backupError("restore", `No show backups (*.ndjson) in ${directory}.`, "NotFound"),
    );
  }

  return slugs;
});

const restoreLine = (result: Output<"restore_podcast">) => {
  const records = Object.values(result.counts).reduce((sum, count) => sum + count, 0);
  const assets = `${result.verifiedAssets.length} public R2 files found`;

  return result.dryRun
    ? `[dry-run] ${result.slug}: ${records} records, ${assets}, feed.xml ${result.wouldRegenerateFeed ? "would be rebuilt" : "unchanged"}`
    : `Restored ${result.slug}: ${records} records, ${assets}, feed.xml ${result.feedRegenerated ? "rebuilt" : "unchanged"}`;
};

const restoreShow = Effect.fn(function* (
  client: Client,
  directory: string,
  slug: string,
  createdAt: string | undefined,
  dryRun: boolean,
) {
  const fs = yield* FileSystem.FileSystem;
  const file = join(directory, `${slug}.ndjson`);
  const metadata = createdAt ? { slug, dryRun, createdAt } : { slug, dryRun };

  const restore = Effect.fn(function* () {
    if ((yield* fs.stat(file)).size <= 1024n * 1024n) {
      return yield* client.call("restore_podcast", {
        ...metadata,
        ndjson: yield* fs.readFileString(file),
      });
    }

    const uploadId = randomUUID();
    const hash = createHash("sha256");
    let parts = 0;
    yield* Effect.addFinalizer(() =>
      client.call("stage_restore", { slug, uploadId, page: null }).pipe(Effect.ignore),
    );
    yield* fs.stream(file, { chunkSize: 48 * 1024 }).pipe(
      Stream.tap((bytes) => Effect.sync(() => hash.update(bytes))),
      Stream.decodeText(),
      Stream.runForEach((chunk) =>
        Effect.gen(function* () {
          if (!chunk.length) {
            return;
          }

          yield* client.call("stage_restore", { slug, uploadId, page: { index: parts, chunk } });
          parts++;
        }),
      ),
    );

    return yield* client.call("restore_podcast", {
      ...metadata,
      ndjson: { uploadId, parts, sha256: hash.digest("hex") },
    });
  });

  const result = yield* restore().pipe(
    Effect.scoped,
    Effect.mapError((error) =>
      backupError(
        "restore",
        `Failed to restore "${slug}": ${error.message}`,
        "code" in error ? error.code : undefined,
      ),
    ),
  );

  yield* Console.error(restoreLine(result));

  return result;
});

type CollaboratorEntry = typeof Collaborator.Type;

const activeShows = (member: CollaboratorEntry, restored: ReadonlySet<string>, now: number) =>
  member.revokedAt || (member.expiresAt && Date.parse(member.expiresAt) <= now)
    ? []
    : member.shows.filter((slug) => restored.has(slug));

const registerCollaborator = Effect.fn(function* (
  client: Client,
  member: CollaboratorEntry,
  shows: ReadonlyArray<string>,
) {
  const status = yield* client
    .call("add_collaborator", {
      idempotencyKey: `restore-collaborator-${member.id}`,
      email: member.email,
      shows: [...shows],
      capabilities: [...member.capabilities],
      expiresAt: member.expiresAt,
    })
    .pipe(
      Effect.as("registered" as const),
      Effect.catch((error) =>
        error.code === "Conflict"
          ? Effect.succeed("already-registered" as const)
          : Effect.fail(
              backupError(
                "restore",
                `Failed to re-register collaborator ${member.email}: ${error.message}`,
                error.code,
              ),
            ),
      ),
    );

  yield* Console.error(
    status === "registered"
      ? `Re-registered collaborator ${member.email} (${shows.join(", ")})`
      : `Collaborator ${member.email} already registered`,
  );

  return status;
});

const restoreCollaborators = Effect.fn(function* (
  client: Client,
  collaborators: ReadonlyArray<CollaboratorEntry>,
  slugs: ReadonlyArray<string>,
  dryRun: boolean,
) {
  const restored = new Set(slugs);
  const now = Date.now();
  const results = [];

  for (const member of collaborators) {
    const shows = activeShows(member, restored, now);

    if (shows.length && dryRun) {
      yield* Console.error(
        `[dry-run] Would re-register collaborator ${member.email} (${shows.join(", ")})`,
      );
      results.push({ email: member.email, shows, status: "would-register" as const });
    } else if (shows.length) {
      const status = yield* registerCollaborator(client, member, shows);
      results.push({ email: member.email, shows, status });
    }
  }

  return results;
});

export const restoreMetadata = Effect.fn(function* (
  connection: BackupConnection,
  options: { readonly directory: string; readonly dryRun: boolean; readonly show?: string },
) {
  const fs = yield* FileSystem.FileSystem;
  const directory = resolve(options.directory);

  if (!(yield* fs.exists(directory))) {
    return yield* Effect.fail(
      backupError("restore", `Backup folder not found: ${directory}`, "NotFound"),
    );
  }

  const client = createClient(connection);
  const saved = yield* readDirectoryBackup(directory);
  const slugs = yield* backupSlugs(directory, saved, options.show);
  const createdAt = new Map((saved?.shows ?? []).map((entry) => [entry.slug, entry.createdAt]));
  const shows = [];

  for (const slug of slugs) {
    shows.push(yield* restoreShow(client, directory, slug, createdAt.get(slug), options.dryRun));
  }

  const collaborators = saved?.collaborators?.length
    ? yield* restoreCollaborators(client, saved.collaborators, slugs, options.dryRun)
    : [];

  yield* Console.error(reauthorizeNote);
  yield* Console.error(
    options.dryRun
      ? `Dry run complete for ${slugs.length} show(s). Nothing was changed.`
      : `Restore complete for ${slugs.length} show(s).`,
  );

  return { directory, dryRun: options.dryRun, shows, collaborators, note: reauthorizeNote };
});
