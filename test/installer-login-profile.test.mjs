import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { NodeServices } from "@effect/platform-node";
import { tsImport } from "tsx/esm/api";

const { login, podsteadScopes } = await tsImport(
  "../packages/installer/src/login.ts",
  import.meta.url,
);

const accounts = [
  { id: "0123456789abcdef0123456789abcdef", name: "Podcasts" },
  { id: "fedcba9876543210fedcba9876543210", name: "Work" },
];

const cloudflare = (visible, seen) => async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  seen.push(`${request.method} ${url.origin}${url.pathname}`);

  if (url.pathname === "/oauth2/device/auth") {
    seen.push(`scopes ${new URLSearchParams(await request.text()).get("scope")}`);

    return Response.json({
      device_code: "device",
      user_code: "ABCD-EFGH",
      verification_uri: "https://dash.cloudflare.com/oauth2/device",
      expires_in: 600,
      interval: 1,
    });
  }

  if (url.pathname === "/oauth2/token") {
    return Response.json({
      access_token: "access-token",
      refresh_token: "refresh-token",
      expires_in: 3600,
      scope: [...podsteadScopes, "offline_access"].join(" "),
      token_type: "bearer",
    });
  }

  if (url.pathname === "/client/v4/memberships") {
    assert.equal(request.headers.get("authorization"), "Bearer access-token");

    return Response.json({
      success: true,
      result: visible.map((account) => ({ status: "accepted", account })),
    });
  }

  return new Response("not found", { status: 404 });
};

const signIn = async (visible, accountId, profile) => {
  const home = await mkdtemp(join(tmpdir(), "podstead-login-"));
  const seen = [];
  const events = [];
  const original = globalThis.fetch;
  process.env.ALCHEMY_HOME = home;
  delete process.env.ALCHEMY_PROFILE;

  if (profile) {
    process.env.ALCHEMY_PROFILE = profile;
  }

  globalThis.fetch = cloudflare(visible, seen);

  try {
    const error = await Effect.runPromise(
      login({ accountId, report: (event) => events.push(event) }).pipe(
        Effect.provide(NodeServices.layer),
        Effect.match({ onSuccess: () => undefined, onFailure: (error) => error.message }),
      ),
    );

    return { home, seen, events, error };
  } finally {
    globalThis.fetch = original;
  }
};

const files = async (dir) =>
  (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

await test("login creates the Alchemy profile ALCHEMY_PROFILE names when it does not exist yet", async () => {
  const { home, events, error } = await signIn(
    accounts.slice(0, 1),
    undefined,
    "podstead-live-test",
  );

  try {
    assert.equal(error, undefined);
    assert.equal(events.at(-1).profile, "podstead-live-test");
    assert.ok(
      (await files(home)).some((file) =>
        file.endsWith(join("profiles", "podstead-live-test", "cloudflare.json")),
      ),
    );
  } finally {
    delete process.env.ALCHEMY_PROFILE;
    await rm(home, { recursive: true, force: true });
  }
});
