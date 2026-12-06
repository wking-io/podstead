import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { NodeServices } from "@effect/platform-node";
import { tsImport } from "tsx/esm/api";

const { login, podsteadScopes } = await tsImport(
  "../packages/installer/src/login.ts",
  import.meta.url,
);

const { partitionOAuthScopes } = await tsImport(
  "@alchemy.run/cloudflare/Auth/OAuthScopes",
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

  if (url.pathname === "/client/v4/user") {
    assert.equal(request.headers.get("authorization"), "Bearer access-token");

    return Response.json({ success: true, result: { email: "owner@podcasts.example" } });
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

await test("every Podstead login scope is one Cloudflare's OAuth client offers", () => {
  assert.deepEqual(partitionOAuthScopes(podsteadScopes).dropped, []);
});

await test("login prints one link, then saves an OAuth grant for the only account", async () => {
  const { home, seen, events, error } = await signIn(accounts.slice(0, 1));

  try {
    assert.equal(error, undefined);
    assert.equal(events.filter((event) => event.event === "authorize").length, 1);
    assert.match(
      events[0].url,
      /^https:\/\/dash\.cloudflare\.com\/oauth2\/device\?user_code=ABCD-EFGH/,
    );
    assert.deepEqual(events[1], {
      event: "connected",
      account: accounts[0],
      profile: "default",
      email: "owner@podcasts.example",
    });
    assert.equal(seen.filter((line) => line.endsWith("/oauth2/device/auth")).length, 1);
    assert.ok(
      seen.some((line) => line.includes("access-app.write") && line.includes("offline_access")),
    );

    const saved = await Promise.all((await files(home)).map((file) => readFile(file, "utf8")));
    const all = saved.join("\n");
    assert.match(all, /"method":\s*"oauth"/);
    assert.match(all, new RegExp(accounts[0].id));
    assert.match(all, /refresh-token/);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

await test("login with several accounts saves nothing until one is named", async () => {
  const unnamed = await signIn(accounts);

  try {
    assert.match(unnamed.error, /several accounts\. Nothing was saved/);
    assert.match(unnamed.error, /--account-id/);
    assert.equal(
      (await files(unnamed.home)).some((file) => file.endsWith("cloudflare.json")),
      false,
    );
  } finally {
    await rm(unnamed.home, { recursive: true, force: true });
  }

  const named = await signIn(accounts, accounts[1].id);

  try {
    assert.equal(named.error, undefined);
    assert.equal(named.events.at(-1).account.id, accounts[1].id);
  } finally {
    await rm(named.home, { recursive: true, force: true });
  }
});
