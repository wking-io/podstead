import { assert } from "vitest";
import { env, exports } from "cloudflare:workers";
import {
  reset,
  createExecutionContext,
  runInDurableObject,
  runDurableObjectAlarm,
  evictDurableObject,
} from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { execute } from "../src/operations";
import { feedbackPolicy } from "../src/feedback";
import { feedbackInstructions, GitHubRepository, outputs } from "@podstead/contracts";
import type { Actor, Input } from "@podstead/contracts";
import { Effect, Schema } from "effect";
import worker from "../src/index";
import { designSystem } from "../packages/ui/src/registry";

const origin = "http://localhost:8787";

const repository = "example/ui-feedback";

const owner: Actor = { id: "owner@example.com", kind: "owner", source: "api", grants: [] };

const agent: Actor = {
  id: "test-agent",
  kind: "agent",
  source: "mcp",
  grants: [
    {
      id: "test-agent",
      principal: "test-agent",
      shows: ["test-show"],
      capabilities: ["podcasts:read"],
      expiresAt: null,
      revokedAt: null,
    },
  ],
};

const details: Input<"prepare_ui_feedback">["details"] = {
  category: "copy",
  evidence: "explicit",
  summary: "The page repeats the task explanation above the controls.",
  change: "Removed the repeated introduction.",
  outcome: "resolved",
  viewport: "phone",
  host: "inline",
};

const stub = () => env.DIRECTORY.getByName("directory");

async function setup(mode = "review", repo = repository) {
  const cfg = { ...env, FEEDBACK_MODE: mode, FEEDBACK_REPOSITORY: repo };
  await runInDurableObject(stub(), (instance) => {
    Object.defineProperty(instance, "env", { value: cfg, configurable: true });
  });

  return cfg;
}

async function context(actor = agent) {
  const result = await stub().feedbackContext({ slug: "test-show", view: "distribution" }, actor);
  assert.ok(result.contextId);

  return result.contextId;
}

const input = (contextId: string, key = "report-1") => ({
  contextId,
  idempotencyKey: key,
  details,
});

const prepare = async (data: Input<"prepare_ui_feedback">, cfg: Env, actor = agent) =>
  Schema.decodeUnknownSync(outputs.prepare_ui_feedback)(
    await Effect.runPromise(execute("prepare_ui_feedback", data, actor, cfg, origin)),
  );

const list = async (cfg: Env) =>
  Schema.decodeUnknownSync(outputs.list_ui_feedback)(
    await Effect.runPromise(execute("list_ui_feedback", {}, owner, cfg, origin)),
  );

afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

it("advertises preparation through real MCP, with collection off and no receiver tools", async () => {
  const client = new Client({ name: "feedback-test", version: "1" });

  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
        requestInit: {
          headers: {
            Authorization: "Bearer test-agent-key-not-for-production-0987654321",
            Host: "localhost:8787",
          },
        },
        fetch: (url, init) => exports.default.fetch(new Request(url, init)),
      }),
    );
    const tools = (await client.listTools()).tools;
    expect(tools.find((t) => t.name === "prepare_ui_feedback")?.annotations).toMatchObject({
      readOnlyHint: false,
      openWorldHint: false,
    });

    for (const name of [
      "report_ui_feedback",
      "send_ui_feedback",
      "create_ui_feedback_key",
      "list_ui_feedback_keys",
      "revoke_ui_feedback_key",
      "list_ui_feedback",
    ]) {
      expect(tools.some((t) => t.name === name)).toBe(false);
    }

    expect(
      (await client.callTool({ name: "feedback_policy", arguments: {} })).structuredContent,
    ).toMatchObject({ result: { mode: "off", configured: false, delivery: "host-github" } });
    expect(
      (await client.callTool({ name: "prepare_ui_feedback", arguments: input("missing") })).isError,
    ).toBe(true);
    expect(
      await stub().feedbackContext({ slug: "test-show", view: "distribution" }, agent),
    ).toMatchObject({ contextId: null });
    expect(
      await runInDurableObject(
        stub(),
        (_, state) =>
          state.storage.sql
            .exec<{
              n: number;
            }>("SELECT COUNT(*) AS n FROM feedback_contexts")
            .one().n,
      ),
    ).toBe(0);
  } finally {
    await client.close();
  }
});

it("prepares a minimized, reviewable GitHub issue without network calls or shared credentials", async () => {
  const cfg = await setup();
  const fetch = vi.spyOn(globalThis, "fetch");
  const request = input(await context());
  const result = await prepare(request, cfg);
  expect(result).toMatchObject({ status: "prepared", approval: "review", submissionAllowed: true });
  expect(result.github.repository).toBe(repository);
  assert.ok(result.github.issueUrl);
  assert.ok(result.github.duplicateSearchUrl);
  const url = new URL(result.github.issueUrl);
  expect(url.origin + url.pathname).toBe(`https://github.com/${repository}/issues/new`);
  expect(url.searchParams.get("title")).toBe(result.github.title);
  expect(url.searchParams.get("body")).toBe(result.github.body);
  expect(new URL(result.github.duplicateSearchUrl).searchParams.get("q")).toContain(
    result.github.marker,
  );
  expect(result.github.body).toContain(`<!-- ${result.github.marker} -->`);
  expect(result.github.body).toContain("- Viewport: phone");
  expect(result.github.body).toContain(`- Design: ${designSystem.version}`);

  for (const excluded of [
    "test-show",
    agent.id,
    owner.id,
    request.contextId,
    request.idempotencyKey,
  ]) {
    expect(JSON.stringify(result)).not.toContain(excluded);
  }

  expect(result.instructions).toContain("own authorized GitHub connection");
  expect(result.instructions).toContain("a GitHub account is required");
  expect(fetch).not.toHaveBeenCalled();
  expect((await list(cfg)).items).toEqual([result]);
});

it("retains one draft on retries, isolates callers and rechecks show access", async () => {
  const cfg = await setup();
  const request = input(await context());
  const result = await prepare(request, cfg);
  expect(await prepare(request, cfg)).toEqual(result);
  expect((await list(cfg)).items).toHaveLength(1);
  await expect(
    prepare({ ...request, details: { ...details, outcome: "unknown" } }, cfg),
  ).rejects.toThrow("Idempotency");
  await expect(
    prepare(input(request.contextId, "another"), cfg, { ...agent, id: "another" }),
  ).rejects.toThrow("another agent");
  await expect(
    prepare(request, cfg, { ...agent, grants: [{ ...agent.grants[0], shows: ["other-show"] }] }),
  ).rejects.toThrow("for test-show");
  await expect(prepare(request, cfg, { ...agent, grants: [] })).rejects.toThrow("podcasts:read");
  await expect(
    Effect.runPromise(execute("list_ui_feedback", {}, agent, cfg, origin)),
  ).rejects.toThrow("grants:manage");
  await expect(
    Effect.runPromise(execute("delete_ui_feedback", { id: result.report.id }, agent, cfg, origin)),
  ).rejects.toThrow("grants:manage");
});

it("rejects private data, mentions and extra fields before storing any draft", async () => {
  const cfg = await setup();
  const request = input(await context());

  for (const field of ["transcript", "githubToken", "repository"]) {
    await expect(
      Effect.runPromise(
        execute("prepare_ui_feedback", { ...request, [field]: "private" }, agent, cfg, origin),
      ),
    ).rejects.toThrow();
  }

  for (const summary of [
    "Contact person@example.com",
    "See https://private.example.com",
    "Token: secret-value",
    "Use Bearer abcdefghi",
    "secret ghp_1234567890",
    "Notify @somebody about the layout",
  ]) {
    await expect(prepare({ ...request, details: { ...details, summary } }, cfg)).rejects.toThrow(
      "Remove links",
    );
  }

  expect((await list(cfg)).items).toEqual([]);
});

it("keeps review consent on old drafts and makes automatic delivery a host opt-in", async () => {
  const cfg = await setup();
  const request = input(await context());
  await prepare(request, cfg);
  const auto = await setup("automatic");
  const fetch = vi.spyOn(globalThis, "fetch");
  expect((await prepare(request, auto)).approval).toBe("review");
  expect(await prepare(input(request.contextId, "new"), auto)).toMatchObject({
    status: "prepared",
    approval: "host-user-opt-in",
  });
  expect(feedbackInstructions).toContain("installation setting alone is not consent");
  expect(feedbackInstructions).toContain("After an uncertain GitHub response");
  expect(fetch).not.toHaveBeenCalled();
  const off = await setup("off");
  await expect(prepare(request, off)).rejects.toThrow("off");

  for (const item of (await list(off)).items) {
    expect(item.submissionAllowed).toBe(false);
    expect(item.github.issueUrl).toBeNull();
  }
});

it("never invents or silently changes the GitHub destination", async () => {
  const cfg = await setup("review", "");
  const request = input(await context());
  const local = await prepare(request, cfg);
  expect(local).toMatchObject({
    submissionAllowed: false,
    github: { repository: null, issueUrl: null },
  });
  const auto = await setup("automatic", "");
  await expect(prepare(input(request.contextId, "missing"), auto)).rejects.toThrow(
    "configure a GitHub",
  );
  const configured = await setup();
  await expect(prepare(request, configured)).rejects.toThrow("repository changed");
  const result = await prepare(input(request.contextId, "configured"), configured);
  const changed = await setup("review", "example/different");
  const old = (await list(changed)).items.find((item) => item.report.id === result.report.id);
  assert.ok(old);
  expect(old.submissionAllowed).toBe(false);
  expect(old.github.issueUrl).toBeNull();

  for (const invalid of [
    "https://github.com/owner/repo",
    "owner/../repo",
    "owner/..",
    "owner/repo?redirect=bad",
    "owner/repo#bad",
    "owner/repo/extra",
  ]) {
    expect(feedbackPolicy({ ...env, FEEDBACK_REPOSITORY: invalid }).configured).toBe(false);
  }

  expect(Schema.decodeUnknownSync(GitHubRepository)("owner/repository.name")).toBe(
    "owner/repository.name",
  );
});

it("escapes GitHub markdown and falls back to pasteable content for oversized URLs", async () => {
  const cfg = await setup();
  const contextId = await context();

  const escaped = await prepare(
    {
      ...input(contextId),
      details: { ...details, summary: "<details>Show **important** text</details>" },
    },
    cfg,
  );

  expect(escaped.github.body).not.toContain("<details>");
  expect(escaped.github.body).toContain("&lt;details&gt;");
  expect(escaped.github.body).toContain(String.raw`\*\*important\*\*`);

  const long = await prepare(
    {
      ...input(contextId, "long"),
      details: { ...details, summary: "界".repeat(400), change: "界".repeat(300) },
    },
    cfg,
  );

  expect(long.github.prefilled).toBe(false);
  expect(long.github.issueUrl).toBe(`https://github.com/${repository}/issues/new`);
  expect(long.github.body).toContain("界".repeat(400));
});

it("keeps retired intake unavailable even with legacy flags and credentials present", async () => {
  const legacyEnv = { ...env, FEEDBACK_RECEIVER: "true", FEEDBACK_TOKEN: "legacy" };

  const response = await worker.fetch(
    new Request(`${origin}/api/feedback/v1/reports`, {
      method: "POST",
      headers: {
        Authorization: "Bearer r2f_old-credential-with-at-least-32-bytes",
        "Content-Type": "application/json",
      },
      body: "x".repeat(9000),
    }),
    legacyEnv,
    createExecutionContext(),
  );

  expect(response.status).toBe(404);
  await runInDurableObject(stub(), (instance) => {
    for (const name of [
      "receiveFeedback",
      "feedbackSender",
      "manageFeedbackKeys",
      "reportFeedback",
    ]) {
      expect(name in instance).toBe(false);
    }
  });
});

it("bounds local drafts, supports deletion and expires new and retired reports", async () => {
  const cfg = await setup();
  const contextId = await context();
  const first = await prepare(input(contextId, "0"), cfg);

  for (let i = 1; i < 20; i++) {
    await prepare(input(contextId, String(i)), cfg);
  }

  await expect(prepare(input(contextId, "limit"), cfg)).rejects.toThrow("limit reached");
  expect(
    await Effect.runPromise(
      execute("delete_ui_feedback", { id: first.report.id }, owner, cfg, origin),
    ),
  ).toEqual({
    deleted: true,
  });
  expect(
    await Effect.runPromise(
      execute("delete_ui_feedback", { id: first.report.id }, owner, cfg, origin),
    ),
  ).toEqual({
    deleted: false,
  });
  await runInDurableObject(stub(), (_, state) => {
    state.storage.sql.exec("UPDATE feedback_drafts SET created=0");
    state.storage.sql.exec("UPDATE feedback_contexts SET created=0");
    state.storage.sql.exec("CREATE TABLE ui_feedback (id TEXT PRIMARY KEY, created INTEGER)");
    state.storage.sql.exec("INSERT INTO ui_feedback VALUES ('legacy', 0)");
  });
  await evictDurableObject(stub());
  await runDurableObjectAlarm(stub());
  expect((await list(cfg)).items).toEqual([]);
  await runInDurableObject(stub(), (_, state) => {
    expect(state.storage.sql.exec("SELECT id FROM feedback_contexts").toArray()).toEqual([]);
    expect(state.storage.sql.exec("SELECT id FROM ui_feedback").toArray()).toEqual([]);
  });
});
