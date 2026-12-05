import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { Deferred, Effect, Fiber, Schema } from "effect";
import { NodeServices } from "@effect/platform-node";
import {
  digest,
  Manifest,
  packageNames,
  validateSource,
  verifyArtifacts,
  Version,
} from "../scripts/release/artifacts.ts";
import {
  publicationPlan,
  registryVersion,
  requirePublishAuthorization,
  requireApprovedNotes,
  requireRegisteredPackages,
  requireTrustedPublishers,
} from "../scripts/release/registry.ts";

const version = "0.1.0";

const commit = "a".repeat(40);

const notes = Buffer.from(`# Podstead ${version}\n\nDraft release notes.\n`);

const packages = packageNames.map((name) => {
  const bytes = Buffer.from(name);

  return {
    name: `@podstead/${name}`,
    filename: `podstead-${name}-${version}.tgz`,
    integrity: `sha512-${digest(bytes, "sha512")}`,
    sha256: digest(bytes),
  };
});

const manifest = Schema.decodeUnknownSync(Manifest)({
  format: 1,
  version,
  commit,
  notesSha256: digest(notes),
  packages,
});

async function artifactFixture() {
  const directory = await mkdtemp(join(tmpdir(), "podstead-release-test-"));
  await writeFile(join(directory, "manifest.json"), JSON.stringify(manifest));
  await writeFile(join(directory, "release-notes.md"), notes);

  for (const [index, name] of packageNames.entries()) {
    const pkg = manifest.packages[index];
    assert.ok(pkg);
    await writeFile(join(directory, pkg.filename), name);
  }

  return directory;
}

const verify = (directory: string) =>
  Effect.runPromise(verifyArtifacts(directory).pipe(Effect.provide(NodeServices.layer)));

await test("retained artifacts verify and reject changed package bytes", async () => {
  const directory = await artifactFixture();

  try {
    assert.deepEqual(await verify(directory), manifest);
    await writeFile(join(directory, `podstead-sdk-${version}.tgz`), "tampered");
    await assert.rejects(verify(directory), /artifact changed/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test("release notes, extra files and incomplete preparation cannot pass verification", async () => {
  const directory = await artifactFixture();

  try {
    await writeFile(join(directory, "release-notes.md"), "changed");
    await assert.rejects(verify(directory), /Release notes changed/);
    await writeFile(join(directory, "release-notes.md"), notes);
    await writeFile(join(directory, "extra.tgz"), "unexpected");
    await assert.rejects(verify(directory), /Unexpected files/);
    await rm(join(directory, "extra.tgz"));
    await rm(join(directory, "manifest.json"));
    await assert.rejects(verify(directory));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test("duplicate or substituted package identities cannot pass verification", async () => {
  const directory = await artifactFixture();

  try {
    await writeFile(
      join(directory, "manifest.json"),
      JSON.stringify({
        ...manifest,
        packages: [manifest.packages[0], manifest.packages[0], ...manifest.packages.slice(2)],
      }),
    );
    await assert.rejects(verify(directory), /identities or order/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test("version syntax rejects tags, prereleases and command or path injection", () => {
  const decode = Schema.decodeUnknownSync(Version);
  assert.equal(decode(version), version);

  for (const value of ["v0.1.0", "01.2.3", "0.1.0-rc.1", "../../foo", "0.1.0; echo bad", ""]) {
    assert.throws(() => decode(value));
  }
});

await test("release source rejects workspace and lockfile version drift", async () => {
  const directory = await mkdtemp(join(tmpdir(), "podstead-release-source-"));
  const entries: Record<string, { name: string; version: string }> = {};

  try {
    for (const path of [
      "",
      "apps/worker",
      "packages/contracts",
      "packages/core",
      ...packageNames.map((name) => `packages/${name}`),
    ]) {
      await mkdir(join(directory, path), { recursive: true });
      entries[path] = { name: path || "root", version };
      await writeFile(join(directory, path, "package.json"), JSON.stringify(entries[path]));
    }

    await writeFile(
      join(directory, "package-lock.json"),
      JSON.stringify({ version, packages: entries }),
    );
    await mkdir(join(directory, "packages/cli/workspace"), { recursive: true });

    const template = {
      dependencies: Object.fromEntries(packageNames.map((name) => [`@podstead/${name}`, version])),
    };

    await writeFile(
      join(directory, "packages/cli/workspace/package.json"),
      JSON.stringify(template),
    );
    await mkdir(join(directory, "docs/releases"), { recursive: true });
    await writeFile(join(directory, `docs/releases/${version}.md`), notes);

    const check = () =>
      Effect.runPromise(
        validateSource(version, directory).pipe(Effect.provide(NodeServices.layer)),
      );

    assert.equal(await check(), version);
    await writeFile(
      join(directory, "packages/ui/package.json"),
      JSON.stringify({ name: "ui", version: "0.2.0" }),
    );
    await assert.rejects(check(), /Version mismatch/);
    await writeFile(
      join(directory, "packages/ui/package.json"),
      JSON.stringify(entries["packages/ui"]),
    );
    template.dependencies["@podstead/ui"] = "0.2.0";
    await writeFile(
      join(directory, "packages/cli/workspace/package.json"),
      JSON.stringify(template),
    );
    await assert.rejects(check(), /Workspace template/);
    template.dependencies["@podstead/ui"] = version;
    await writeFile(
      join(directory, "packages/cli/workspace/package.json"),
      JSON.stringify(template),
    );
    await writeFile(
      join(directory, "package-lock.json"),
      JSON.stringify({ version: "0.2.0", packages: entries }),
    );
    await assert.rejects(check(), /Lockfile version/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test("publication resumes identical partial releases and rejects conflicting bytes before publishing", () => {
  const existing = manifest.packages.map((pkg) => ({
    name: pkg.name,
    version,
    dist: { integrity: pkg.integrity },
  }));

  assert.deepEqual(publicationPlan(manifest, existing), []);
  assert.deepEqual(
    publicationPlan(manifest, [existing[0] ?? null, ...manifest.packages.slice(1).map(() => null)]),
    manifest.packages.slice(1),
  );
  assert.throws(
    () =>
      publicationPlan(manifest, [
        null,
        { name: "@podstead/ui", version, dist: { integrity: "different" } },
        ...manifest.packages.slice(2).map(() => null),
      ]),
    /differs/,
  );
  assert.throws(() => publicationPlan(manifest, []), /Incomplete/);
});

await test("publication defaults to disabled and requires the exact main source", () => {
  const env = {
    PODSTEAD_RELEASE_ENABLED: "true",
    GITHUB_ACTIONS: "true",
    GITHUB_REPOSITORY: "wking-io/podstead",
    GITHUB_REF: "refs/heads/main",
    GITHUB_SHA: commit,
  };

  assert.throws(() => requirePublishAuthorization(manifest, {}), /disabled/);
  assert.doesNotThrow(() => requirePublishAuthorization(manifest, env));

  for (const changed of [
    { PODSTEAD_RELEASE_ENABLED: "false" },
    { GITHUB_REF: "refs/heads/feature" },
    { GITHUB_REPOSITORY: "fork/podstead" },
    { GITHUB_SHA: "b".repeat(40) },
  ]) {
    assert.throws(() => requirePublishAuthorization(manifest, { ...env, ...changed }));
  }
});

await test("registry preflight distinguishes missing versions from outages and malformed responses", async () => {
  let status = 404;
  let body = "{}";

  const server = createServer((request, response) => {
    request.resume();
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(body);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
      server.address(),
    );

    const read = () =>
      Effect.runPromise(registryVersion("@podstead/sdk", version, `http://127.0.0.1:${port}`));

    assert.equal(await read(), null);
    status = 503;
    await assert.rejects(read(), /503/);
    status = 200;
    await assert.rejects(read());
    body = JSON.stringify({
      name: "@podstead/sdk",
      version,
      dist: { integrity: manifest.packages[0]?.integrity },
    });
    assert.equal((await read())?.name, "@podstead/sdk");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
});

await test("interrupting a registry body read closes the HTTP request", async () => {
  const started = Deferred.makeUnsafe<void>();
  const closed = Deferred.makeUnsafe<void>();

  const server = createServer((request, response) => {
    request.resume();
    response.writeHead(200, { "Content-Type": "application/json" });
    response.write('{"name":');
    response.on("close", () => Deferred.doneUnsafe(closed, Effect.void));
    Deferred.doneUnsafe(started, Effect.void);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
      server.address(),
    );

    const fiber = Effect.runFork(
      registryVersion("@podstead/sdk", version, `http://127.0.0.1:${port}`),
    );

    await Effect.runPromise(Deferred.await(started));
    await Effect.runPromise(Fiber.interrupt(fiber));
    await Effect.runPromise(Deferred.await(closed));
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
});

await test("draft release notes cannot authorize publication", () => {
  assert.throws(
    () => requireApprovedNotes("# Podstead 0.1.0\n\nStatus: draft\n"),
    /final owner approval/,
  );
  assert.throws(() => requireApprovedNotes("# Podstead 0.1.0\n"), /final owner approval/);
  assert.doesNotThrow(() => requireApprovedNotes("# Podstead 0.1.0\n\nStatus: approved\n"));
});

await test(
  "interrupting a registry request before headers aborts immediately",
  { timeout: 5000 },
  async () => {
    const started = Deferred.makeUnsafe<void>();
    const closed = Deferred.makeUnsafe<void>();

    const server = createServer((request, response) => {
      request.resume();
      response.on("close", () => Deferred.doneUnsafe(closed, Effect.void));
      Deferred.doneUnsafe(started, Effect.void);
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    try {
      const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
        server.address(),
      );

      const fiber = Effect.runFork(
        registryVersion("@podstead/sdk", version, `http://127.0.0.1:${port}`),
      );

      await Effect.runPromise(Deferred.await(started));
      await Effect.runPromise(Fiber.interrupt(fiber));
      await Effect.runPromise(Deferred.await(closed));
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  },
);

async function registryServer(respond: (method: string, path: string, auth: string) => number) {
  const server = createServer((request, response) => {
    request.resume();

    const status = respond(
      request.method ?? "",
      request.url ?? "",
      request.headers.authorization ?? "",
    );

    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ value: "github-id-token", token: "npm-token" }));
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
    server.address(),
  );

  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => {
      server.closeAllConnections();

      return new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

await test("release preflight names packages that are not on npm yet", async () => {
  let status = 200;
  const missing = new Set<string>();

  const registry = await registryServer((_, path) =>
    missing.has(decodeURIComponent(path.slice(1))) ? 404 : status,
  );

  const names = manifest.packages.map((pkg) => pkg.name);
  const check = () => Effect.runPromise(requireRegisteredPackages(names, registry.origin));

  try {
    await check();
    missing.add("@podstead/installer");
    await assert.rejects(check(), /Not on npm yet: @podstead\/installer\..*bootstrap prerelease/);
    missing.clear();
    status = 503;
    await assert.rejects(check(), /HTTP 503/);
  } finally {
    await registry.close();
  }
});

await test("publication stops before npm publish when a trusted publisher is missing", async () => {
  const exchanged: Array<string> = [];
  const untrusted = new Set<string>();
  const prefix = "/-/npm/v1/oidc/token/exchange/package/";

  const registry = await registryServer((method, path, auth) => {
    if (method === "GET" && path === "/token?audience=npm%3A127.0.0.1") {
      return auth === "Bearer request-token" ? 200 : 401;
    }

    if (method === "POST" && path.startsWith(prefix) && auth === "Bearer github-id-token") {
      const name = path.slice(prefix.length);
      exchanged.push(name);

      return untrusted.has(name) ? 404 : 200;
    }

    return 400;
  });

  const names = manifest.packages.map((pkg) => pkg.name);

  const env = {
    ACTIONS_ID_TOKEN_REQUEST_URL: `${registry.origin}/token`,
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: "request-token",
  };

  const check = (environment: NodeJS.ProcessEnv) =>
    Effect.runPromise(requireTrustedPublishers(names, environment, registry.origin));

  try {
    await assert.rejects(check({}), /id-token: write/);
    await check(env);
    assert.deepEqual(exchanged, [
      "@podstead%2fsdk",
      "@podstead%2fui",
      "@podstead%2fcli",
      "@podstead%2finstaller",
    ]);
    untrusted.add("@podstead%2fcli");
    await assert.rejects(
      check(env),
      /rejected trusted publishing for @podstead\/cli\..*workflow release\.yml and environment npm-release/,
    );
    await assert.rejects(check({ ...env, ACTIONS_ID_TOKEN_REQUEST_TOKEN: "wrong" }), /HTTP 401/);
  } finally {
    await registry.close();
  }
});
