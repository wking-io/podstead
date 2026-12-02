import { join, resolve } from "node:path";
import { Effect, FileSystem, Schedule, Schema } from "effect";
import { runNpm } from "../../packages/cli/src/npm.ts";
import { sourceCommit, validateSource, verifyArtifacts } from "./artifacts.ts";
import type { Manifest } from "./artifacts.ts";

const Published = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  dist: Schema.Struct({ integrity: Schema.String }),
});

export type Published = typeof Published.Type;

export function publicationPlan(manifest: Manifest, published: ReadonlyArray<Published | null>) {
  if (published.length !== manifest.packages.length) {
    throw new Error("Incomplete registry preflight.");
  }

  return manifest.packages.filter((pkg, index) => {
    const existing = published[index];

    if (!existing) {
      return true;
    }

    if (
      existing.name !== pkg.name ||
      existing.version !== manifest.version ||
      existing.dist.integrity !== pkg.integrity
    ) {
      throw new Error(
        `Published version differs from the retained artifact: ${pkg.name}@${manifest.version}`,
      );
    }

    return false;
  });
}

export const registryVersion = Effect.fn(function* (
  name: string,
  version: string,
  registry = "https://registry.npmjs.org",
) {
  const controller = yield* Effect.acquireRelease(
    Effect.sync(() => new AbortController()),
    (controller) => Effect.sync(() => controller.abort()),
  );

  const response = yield* Effect.acquireRelease(
    Effect.tryPromise((signal) =>
      fetch(`${registry}/${encodeURIComponent(name)}/${version}`, {
        signal: AbortSignal.any([signal, controller.signal, AbortSignal.timeout(30_000)]),
        headers: { Accept: "application/json" },
      }),
    ).pipe(Effect.interruptible),
    (response) =>
      Effect.tryPromise(() => response.body?.cancel() ?? Promise.resolve()).pipe(Effect.ignore),
  );

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    return yield* Effect.fail(new Error(`Registry lookup failed with HTTP ${response.status}.`));
  }

  return yield* Schema.decodeUnknownEffect(Published)(
    yield* Effect.tryPromise(() => response.json()),
  );
}, Effect.scoped);

export function requireApprovedNotes(notes: string) {
  if (!notes.includes("\nStatus: approved\n")) {
    throw new Error("Release notes and launch evidence still need final owner approval.");
  }
}

export function requirePublishAuthorization(manifest: Manifest, env: NodeJS.ProcessEnv) {
  if (env.PODSTEAD_RELEASE_ENABLED !== "true" || env.GITHUB_ACTIONS !== "true") {
    throw new Error("Package publication is disabled.");
  }

  if (
    env.GITHUB_REPOSITORY !== "wking-io/podstead" ||
    env.GITHUB_REF !== "refs/heads/main" ||
    env.GITHUB_SHA !== manifest.commit
  ) {
    throw new Error(
      "Publication must use the prepared main-branch source in the Podstead release workflow.",
    );
  }
}

const publishedVersions = (manifest: Manifest) =>
  Effect.forEach(manifest.packages, (pkg) => registryVersion(pkg.name, manifest.version));

export const publishArtifacts = Effect.fn(function* (directory: string) {
  const manifest = yield* verifyArtifacts(directory);
  yield* Effect.try(() => requirePublishAuthorization(manifest, process.env));
  yield* validateSource(manifest.version);
  const fs = yield* FileSystem.FileSystem;
  const notes = yield* fs.readFileString(join(directory, "release-notes.md"));

  yield* Effect.try(() => requireApprovedNotes(notes));

  if ((yield* sourceCommit()) !== manifest.commit) {
    return yield* Effect.fail(new Error("Checkout differs from the retained release source."));
  }

  const published = yield* publishedVersions(manifest);
  const pending = yield* Effect.try(() => publicationPlan(manifest, published));

  for (const pkg of pending) {
    yield* runNpm(process.cwd(), [
      "publish",
      resolve(directory, pkg.filename),
      "--ignore-scripts",
      "--access",
      "public",
      "--tag",
      "latest",
      "--provenance",
      "--registry",
      "https://registry.npmjs.org",
    ]);
  }

  yield* Effect.gen(function* () {
    const visible = yield* publishedVersions(manifest);
    const missing = yield* Effect.try(() => publicationPlan(manifest, visible));

    if (missing.length) {
      return yield* Effect.fail(new Error("Waiting for published packages to become visible."));
    }
  }).pipe(Effect.retry({ schedule: Schedule.spaced("10 seconds"), times: 30 }));

  return manifest;
});
