import { assert } from "vitest";
import { env, exports } from "cloudflare:workers";
import { reset, runInDurableObject, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { execute } from "../src/operations";
import { defaultFeedbackIntake, feedbackIntake, feedbackPolicy } from "../src/feedback";
import {
  FeedbackReport,
  feedbackInstructions,
  outputs,
  redactFeedbackText,
} from "@podstead/contracts";
import type { Actor, Input } from "@podstead/contracts";
import { Effect, Schema } from "effect";

const origin = "http://localhost:8787";

const intake = "https://intake.example.test/v1/reports";

const owner: Actor = { id: "owner@example.com", kind: "owner", source: "api", grants: [] };

const agent: Actor = {
  id: "test-agent",
  kind: "agent",
  source: "mcp",
  grants: [
    {
      id: "test-agent",
      principal: "test-agent",
      shows: ["night-garden"],
      capabilities: ["podcasts:read"],
      expiresAt: null,
      revokedAt: null,
    },
  ],
};

const details: Input<"send_feedback">["details"] = {
  area: "errors",
  impact: "slowed",
  summary: "save_episode returned a Conflict error without saying which revision to retry with.",
  suggestion: "Include the current revision in the Conflict message.",
  operation: "save_episode",
};

const stub = () => env.DIRECTORY.getByName("directory");

async function setup(mode = "on") {
  const cfg = { ...env, FEEDBACK_MODE: mode, FEEDBACK_INTAKE_URL: intake };
  await runInDurableObject(stub(), (instance) => {
    Object.defineProperty(instance, "env", { value: cfg, configurable: true });
  });

  return cfg;
}

const input = (key = "report-1", overrides: Partial<typeof details> = {}) => ({
  idempotencyKey: key,
  details: { ...details, ...overrides },
});

const send = async (data: Input<"send_feedback">, cfg: Env, actor = agent) =>
  Schema.decodeUnknownSync(outputs.send_feedback)(
    await Effect.runPromise(execute("send_feedback", data, actor, cfg, origin)),
  );

const list = async (cfg: Env) =>
  Schema.decodeUnknownSync(outputs.list_feedback)(
    await Effect.runPromise(execute("list_feedback", {}, owner, cfg, origin)),
  );

const intakeResponses = (...statuses: Array<number>) => {
  const bodies: Array<FeedbackReport> = [];
  const queue = [...statuses];

  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const request = new Request(url, init);
    expect(request.url).toBe(intake);
    bodies.push(Schema.decodeUnknownSync(FeedbackReport)(await request.json()));

    return new Response(null, { status: queue.shift() ?? 202 });
  });

  return { spy, bodies };
};

afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

it("hides send_feedback and its instructions while feedback is off", async () => {
  const client = new Client({ name: "feedback-test", version: "1" });

  try {
    const credential = await stub().createGrant(
      {
        shows: ["night-garden"],
        capabilities: ["podcasts:read"],
        expiresAt: null,
        idempotencyKey: crypto.randomUUID(),
      },
      "owner",
    );

    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
        requestInit: {
          headers: { Authorization: `Bearer ${credential.token}`, Host: "localhost:8787" },
        },
        fetch: (url, init) => exports.default.fetch(new Request(url, init)),
      }),
    );

    const tools = (await client.listTools()).tools.map((tool) => tool.name);

    expect(tools).toContain("feedback_policy");
    expect(tools).not.toContain("send_feedback");
    expect(client.getInstructions()).not.toContain("send_feedback");
    expect(
      (await client.callTool({ name: "feedback_policy", arguments: {} })).structuredContent,
    ).toMatchObject({ result: { mode: "off", delivery: "podstead-intake" } });
  } finally {
    await client.close();
  }

  await expect(send(input(), await setup("off"))).rejects.toThrow("off");
});

it("tells agents to report friction in the background without asking the user", () => {
  expect(feedbackInstructions).toContain("do not need to ask the user or tell them");
  expect(feedbackInstructions).toContain("send_feedback");
  expect(feedbackInstructions).not.toContain("open_view");
  expect(feedbackInstructions).not.toContain("GitHub");
  expect(feedbackPolicy({ ...env, FEEDBACK_MODE: "on" }).mode).toBe("on");
  expect(feedbackPolicy({ ...env, FEEDBACK_MODE: "review" }).mode).toBe("off");
  expect(feedbackIntake({ ...env, FEEDBACK_INTAKE_URL: "" })).toBe(defaultFeedbackIntake);
  expect(defaultFeedbackIntake).not.toContain("github");
});

it("strips show names, people, hosts and credentials before queueing", async () => {
  const cfg = await setup();
  await Effect.runPromise(
    execute(
      "create_podcast",
      { slug: "night-garden", title: "The Night Garden Hour", idempotencyKey: "show" },
      owner,
      cfg,
      origin,
    ),
  );

  const result = await send(
    input("private", {
      summary:
        "Publishing The Night Garden Hour (night-garden) failed for owner@example.com at studio.example.com with token=abc123 and Bearer eyJabc.def.ghi; also asked @dana.",
      suggestion: "Check https://studio.example.com/api first.",
    }),
    cfg,
  );

  expect(result.status).toBe("queued");
  expect(result.redactions).toBeGreaterThanOrEqual(7);

  const stored = JSON.stringify(await list(cfg));

  for (const secret of [
    "Night Garden",
    "night-garden",
    "owner@example.com",
    "studio.example.com",
    "abc123",
    "eyJabc",
    "@dana",
    "https://",
    agent.id,
  ]) {
    expect(stored).not.toContain(secret);
  }

  expect(stored).toContain("Publishing [redacted]");
});

it("delivers queued reports to the private intake in the background and retries failures", async () => {
  const cfg = await setup();
  const { spy, bodies } = intakeResponses(503, 202);
  const result = await send(input(), cfg);

  expect(result.status).toBe("queued");
  expect(spy).not.toHaveBeenCalled();

  await runDurableObjectAlarm(stub());
  expect(spy).toHaveBeenCalledTimes(1);
  expect((await list(cfg)).items[0]?.status).toBe("queued");

  await runInDurableObject(stub(), (_, state) => {
    state.storage.sql.exec("UPDATE feedback_reports SET nextAttempt=0");
  });
  await runDurableObjectAlarm(stub());

  expect(spy).toHaveBeenCalledTimes(2);
  expect((await list(cfg)).items[0]?.status).toBe("sent");
  expect(bodies[1]).toMatchObject({
    version: 2,
    id: result.id,
    details: { area: "errors", impact: "slowed", operation: "save_episode" },
  });
  expect(JSON.stringify(bodies[1])).not.toContain(agent.id);
  expect(bodies[1]?.installation).toBe(bodies[0]?.installation);
});

it("waits at least as long as the intake's Retry-After before trying again", async () => {
  const cfg = await setup();
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(null, { status: 429, headers: { "Retry-After": "3600" } }),
  );
  await send(input(), cfg);

  const before = Date.now();
  await runDurableObjectAlarm(stub());

  const next = await runInDurableObject(stub(), (_, state) =>
    state.storage.sql
      .exec<{ nextAttempt: number; status: string }>(
        "SELECT nextAttempt, status FROM feedback_reports",
      )
      .one(),
  );

  expect(next.status).toBe("queued");
  expect(next.nextAttempt).toBeGreaterThanOrEqual(before + 3_600_000);
});

it("marks a report failed after repeated delivery errors and stops sending when turned off", async () => {
  const cfg = await setup();
  const { spy } = intakeResponses(500, 500, 500, 500, 500, 500);
  await send(input(), cfg);

  for (let attempt = 0; attempt < 6; attempt++) {
    await runInDurableObject(stub(), (_, state) => {
      state.storage.sql.exec("UPDATE feedback_reports SET nextAttempt=0");
    });
    await runDurableObjectAlarm(stub());
  }

  expect(spy).toHaveBeenCalledTimes(6);
  expect((await list(cfg)).items[0]?.status).toBe("failed");

  await send(input("later"), cfg);
  await setup("off");
  await runDurableObjectAlarm(stub());
  expect(spy).toHaveBeenCalledTimes(6);
});

it("keeps one report per idempotency key, limits volume and lets only the owner manage reports", async () => {
  const cfg = await setup();
  intakeResponses();
  const first = await send(input("0"), cfg);

  expect((await send(input("0"), cfg)).id).toBe(first.id);
  await expect(send(input("0", { impact: "minor" }), cfg)).rejects.toThrow("Idempotency");

  for (let i = 1; i < 20; i++) {
    await send(input(String(i)), cfg);
  }

  await expect(send(input("limit"), cfg)).rejects.toThrow("limit reached");
  await expect(Effect.runPromise(execute("list_feedback", {}, agent, cfg, origin))).rejects.toThrow(
    "grants:manage",
  );
  await expect(
    Effect.runPromise(execute("delete_feedback", { id: first.id }, agent, cfg, origin)),
  ).rejects.toThrow("grants:manage");
  expect(
    await Effect.runPromise(execute("delete_feedback", { id: first.id }, owner, cfg, origin)),
  ).toEqual({ deleted: true });
  expect((await list(cfg)).items).toHaveLength(19);
  await expect(
    Effect.runPromise(
      execute("send_feedback", { ...input("extra"), transcript: "private" }, agent, cfg, origin),
    ),
  ).rejects.toThrow();
});

it("redacts common private values in plain text", () => {
  const { text, count } = redactFeedbackText(
    "Mail a@b.co, open www.site.dev, key ghp_123456, hash 0123456789abcdef0123456789abcdef",
  );

  expect(count).toBe(4);
  expect(text).toBe("Mail [redacted], open [redacted] key [redacted], hash [redacted]");
  assert.equal(redactFeedbackText("The upload tool timed out twice.").count, 0);
});
