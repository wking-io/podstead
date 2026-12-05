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

type Published = typeof Published.Type;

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

const npmRegistry = "https://registry.npmjs.org";

export const trustedPublisherSetup =
  "Each package needs an npm trusted publisher for GitHub owner wking-io, repository podstead, workflow release.yml and environment npm-release. npm only attaches one to a package that already exists: for a new package name, publish a bootstrap prerelease, configure the trusted publisher on it, and keep that version until the stable release is public. An unused trusted publisher expires after two days, so set it up close to the release.";

const IdToken = Schema.Struct({ value: Schema.String.check(Schema.isMinLength(1)) });

const registryStatus = Effect.fn(function* (url: string, init: RequestInit) {
  const controller = yield* Effect.acquireRelease(
    Effect.sync(() => new AbortController()),
    (controller) => Effect.sync(() => controller.abort()),
  );

  const response = yield* Effect.acquireRelease(
    Effect.tryPromise((signal) =>
      fetch(url, {
        ...init,
        signal: AbortSignal.any([signal, controller.signal, AbortSignal.timeout(30_000)]),
      }),
    ).pipe(Effect.interruptible),
    (response) =>
      Effect.tryPromise(() => response.body?.cancel() ?? Promise.resolve()).pipe(Effect.ignore),
  );

  return response.status;
}, Effect.scoped);

export const requireRegisteredPackages = Effect.fn(function* (
  names: ReadonlyArray<string>,
  registry: string = npmRegistry,
) {
  const statuses = yield* Effect.forEach(names, (name) =>
    registryStatus(`${registry}/${encodeURIComponent(name)}`, {
      headers: { Accept: "application/vnd.npm.install-v1+json" },
    }),
  );

  const unavailable = statuses.find((status) => status !== 404 && (status < 200 || status > 299));

  if (unavailable !== undefined) {
    return yield* Effect.fail(new Error(`Registry lookup failed with HTTP ${unavailable}.`));
  }

  const missing = names.filter((_, index) => statuses[index] === 404);

  if (missing.length) {
    return yield* Effect.fail(
      new Error(`Not on npm yet: ${missing.join(", ")}. ${trustedPublisherSetup}`),
    );
  }
});

export const requireTrustedPublishers = Effect.fn(function* (
  names: ReadonlyArray<string>,
  env: NodeJS.ProcessEnv,
  registry: string = npmRegistry,
) {
  const requestUrl = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const requestToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;

  if (!requestUrl || !requestToken) {
    return yield* Effect.fail(
      new Error(
        `npm trusted publishing needs the id-token: write permission in the publish job. ${trustedPublisherSetup}`,
      ),
    );
  }

  const url = new URL(requestUrl);
  url.searchParams.append("audience", `npm:${new URL(registry).hostname}`);

  const response = yield* Effect.tryPromise(() =>
    fetch(url, {
      headers: { Accept: "application/json", Authorization: `Bearer ${requestToken}` },
      signal: AbortSignal.timeout(30_000),
    }),
  );

  if (!response.ok) {
    return yield* Effect.fail(
      new Error(`GitHub did not issue an OIDC token: HTTP ${response.status}.`),
    );
  }

  const { value } = yield* Schema.decodeUnknownEffect(IdToken)(
    yield* Effect.tryPromise(() => response.json()),
  );

  const statuses = yield* Effect.forEach(names, (name) =>
    registryStatus(`${registry}/-/npm/v1/oidc/token/exchange/package/${name.replace("/", "%2f")}`, {
      method: "POST",
      headers: { Accept: "application/json", Authorization: `Bearer ${value}` },
    }),
  );

  const unavailable = statuses.find((status) => status >= 500);

  if (unavailable !== undefined) {
    return yield* Effect.fail(
      new Error(`npm trusted publishing check failed with HTTP ${unavailable}.`),
    );
  }

  const rejected = names.filter((_, index) => (statuses[index] ?? 0) >= 300);

  if (rejected.length) {
    return yield* Effect.fail(
      new Error(
        `npm rejected trusted publishing for ${rejected.join(", ")}. ${trustedPublisherSetup}`,
      ),
    );
  }
});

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

  if (pending.length) {
    yield* requireTrustedPublishers(
      pending.map((pkg) => pkg.name),
      process.env,
    );
  }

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
