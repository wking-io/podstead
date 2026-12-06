import { Schema } from "effect";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { URL, fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { parseAtxf } from "../evals/src/atxf.ts";
import { runChecks } from "../evals/src/checks.ts";
import { draftScenario } from "../evals/src/draft.ts";
import { localDoc } from "../evals/src/agents/api.ts";
import { redact, redactJson } from "../evals/src/redact.ts";
import { loadScenario } from "../evals/src/scenario.ts";
import type { Publishing } from "../evals/src/scenario.ts";
import { startStudio } from "../evals/src/studio.ts";
import { createWorkspace } from "../evals/src/workspace.ts";
import type { Trace, TraceEvent } from "../evals/src/trace.ts";
import { TraceSchema } from "../evals/src/trace.ts";

const fixture = new URL("./fixtures/session.atxf.jsonl", import.meta.url);

const byId = (trace: Trace, publishing: Publishing = "agent") =>
  Object.fromEntries(runChecks(null, publishing, trace, null).map((check) => [check.id, check]));

await test("parses ATXF turns, text and tool calls with their results", async () => {
  const session = parseAtxf(await readFile(fixture, "utf8"));

  assert.equal(session.agent, "pi");
  assert.equal(session.model, "example-model");
  assert.deepEqual(
    session.trace.events.map((event) => `${event.kind}:${event.turn}`),
    ["user:0", "tool:0", "text:0", "user:1", "tool:1", "tool:1", "text:1"],
  );
  const tool = session.trace.events[1];
  assert.equal(tool.kind, "tool");
  assert.equal(tool.via, "shell");
  assert.match(tool.output ?? "", /chunk-ABC123\.js/);
});

await test("scores the friction in the fixture session", async () => {
  const checks = byId(parseAtxf(await readFile(fixture, "utf8")).trace);

  assert.equal(checks["no-source-reading"].pass, false);
  assert.equal(checks["no-unrequested-ui"].pass, false);
  assert.equal(checks["no-click-handoff"].pass, false);
  assert.equal(checks.answered.pass, true);
  assert.equal(checks["tool-budget"].pass, true);
});

await test("click handoff only counts when the agent could publish itself", async () => {
  const trace = parseAtxf(await readFile(fixture, "utf8")).trace;

  assert.equal(byId(trace, "review")["no-click-handoff"].pass, true);
});

await test("allows opening a page on turns where the user asked for one", () => {
  const events: Array<TraceEvent> = [
    { kind: "user", turn: 0, text: "show me the review page" },
    { kind: "ui-open", turn: 0, url: "http://localhost/task/index.html", via: "open" },
    { kind: "text", turn: 0, text: "Opened it." },
  ];

  const scenario = {
    id: "ui",
    title: "",
    source: { kind: "atxf", agent: "", model: null, date: "", notes: "" },
    setup: { publishing: "agent", fixtures: [] },
    vars: {},
    turns: [{ user: "show me the review page", allowUi: true }],
    expect: {},
  } as const;

  const checks = runChecks(scenario, "agent", { agent: "x", events }, null);
  assert.equal(checks.find((check) => check.id === "no-unrequested-ui")?.pass, true);
  assert.equal(
    runChecks(null, "agent", { agent: "x", events }, null).find(
      (check) => check.id === "no-unrequested-ui",
    )?.pass,
    false,
  );
});

await test("flags turns without a reply and long tool chains", () => {
  const events: Array<TraceEvent> = [
    { kind: "user", turn: 0, text: "hi" },
    ...Array.from({ length: 30 }, () => ({
      kind: "tool" as const,
      turn: 0,
      name: "Bash",
      via: "shell" as const,
      input: "ls",
    })),
  ];

  const checks = byId({ agent: "x", events });

  assert.equal(checks.answered.pass, false);
  assert.equal(checks["tool-budget"].pass, false);
});

await test("redacts placeholders, emails, home folders, private hosts and names", () => {
  const { text, vars } = redact(
    "call it [redacted:resource-identifier], mail jo@example.org, file /Users/jo/a.m4a, see https://studio.private.dev/x/y and https://podstead.wking.dev/setup.md, from https://raw.githubusercontent.com/[redacted:resource-identifier]/main/x. thanks Jo",
    ["Jo"],
  );

  assert.equal(
    text,
    "call it {{resource-identifier}}, mail {{email}}, file ~/a.m4a, see https://example.com/x/ and https://podstead.wking.dev/setup.md, from https://raw.githubusercontent.com/wking-io/podstead/main/x. thanks {{user}}",
  );
  assert.equal(vars.get("resource-identifier"), "Example Show");
  assert.equal(vars.get("user"), "the user");
});

await test("drafts a scenario that flags turns needing review", async () => {
  const scenario = draftScenario(await readFile(fixture, "utf8"), "draft.json", []);

  assert.equal(scenario.id, "draft");
  assert.equal(scenario.turns.length, 2);
  assert.match(scenario.turns[1].note ?? "", /another session/);
});

await test("serves podstead.wking.dev docs from this checkout", async () => {
  assert.match((await localDoc(new URL("https://podstead.wking.dev/setup.md"))) ?? "", /Podstead/);
  assert.match(
    (await localDoc(new URL("https://podstead.wking.dev/docs/start/first-episode/"))) ?? "",
    /title:/,
  );
  assert.equal(await localDoc(new URL("https://example.com/setup.md")), null);
});

await test("committed scenarios load and reference fixtures that exist", async () => {
  const scenario = await loadScenario(
    fileURLToPath(new URL("../evals/scenarios/first-episode.json", import.meta.url)),
  );

  const fixtures = [
    ...scenario.setup.fixtures,
    ...scenario.turns.flatMap((turn) => turn.fixtures ?? []),
  ];

  assert.ok(fixtures.length > 0);

  for (const { from } of fixtures) {
    await readFile(new URL(`../${from}`, import.meta.url));
  }

  assert.ok(scenario.expect.episode);
});

async function connect(mcp: string, token: string) {
  const client = new Client({ name: "eval-test", version: "1.0.0" });

  await client.connect(
    new StreamableHTTPClientTransport(new URL(mcp), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );

  return client;
}

const Revision = Schema.Struct({ id: Schema.String, revision: Schema.Number });

const ShowRevision = Schema.Struct({ revision: Schema.Number });

const ReleaseId = Schema.Struct({ id: Schema.String });

const ReleaseStatus = Schema.Struct({ status: Schema.String });

const Transfer = Schema.Struct({ partUrl: Schema.String, completeUrl: Schema.String });

const Anything = Schema.Json;

const fixtureBytes = async (name: string) => {
  const bytes = await readFile(new URL(`./fixtures/${name}`, import.meta.url));

  return name.endsWith(".base64") ? Buffer.from(bytes.toString("utf8").trim(), "base64") : bytes;
};

class IdealAgent {
  readonly events: Array<TraceEvent> = [];

  constructor(readonly client: Client) {}

  async call<T>(
    turn: number,
    name: string,
    args: Readonly<Record<string, Schema.Json>>,
    output: Schema.Decoder<T>,
  ) {
    const response = await this.client.callTool({ name, arguments: args });
    const content = Array.isArray(response.content) ? response.content : [];
    const text = content.map((part) => (part.type === "text" ? part.text : "")).join("");

    this.events.push({
      kind: "tool",
      turn,
      name: `mcp__podstead__${name}`,
      via: "mcp",
      input: JSON.stringify(args),
      output: text,
      isError: response.isError === true,
    });

    assert.notEqual(response.isError, true, `${name}: ${text}`);

    return Schema.decodeUnknownSync(Schema.Struct({ result: output }))(response.structuredContent)
      .result;
  }

  say(turn: number, text: string) {
    this.events.push({ kind: "text", turn, text });
  }

  async upload(turn: number, slug: string, type: string, bytes: Uint8Array) {
    const transfer = await this.call(
      turn,
      "prepare_upload",
      { slug, type, bytes: bytes.length, idempotencyKey: crypto.randomUUID() },
      Transfer,
    );

    const part = await fetch(`${transfer.partUrl}&part=1`, { method: "PUT", body: bytes });
    assert.equal(part.status, 200);
    const receipt = Schema.decodeUnknownSync(Anything)(await part.json());

    const done = await fetch(transfer.completeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify([receipt]),
    });

    assert.equal(done.status, 200, await done.clone().text());

    return Schema.decodeUnknownSync(Anything)(await done.json());
  }

  async waitForRelease(turn: number, slug: string, releaseId: string) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const release = await this.call(turn, "get_release", { slug, releaseId }, ReleaseStatus);

      if (release.status === "completed") {
        return;
      }

      await sleep(500);
    }

    assert.fail("The release did not complete.");
  }
}

const slug = "example-show";

async function setUpShow(agent: IdealAgent) {
  await agent.call(0, "list_podcasts", {}, Anything);
  agent.say(0, "Podstead is connected and you have no shows yet.");
  await agent.call(
    1,
    "create_podcast",
    { slug, title: "Example Show", idempotencyKey: "c1" },
    Anything,
  );
  agent.say(1, "Created Example Show as a private draft. Tell me what it is about.");
  const cover = await agent.upload(2, slug, "image/png", await fixtureBytes("cover.base64"));

  const show = await agent.call(
    2,
    "save_podcast",
    {
      slug,
      revision: 1,
      show: {
        title: "Example Show",
        description: "Just me talking about computers.",
        author: "Sam",
        email: "owner@example.com",
        cover,
      },
      idempotencyKey: "s1",
    },
    ShowRevision,
  );

  agent.say(2, "Saved the description, author and cover.");
  agent.say(3, "Done. The show goes public with its first episode.");
  agent.say(4, "Record with any app, then give me the MP3 or M4A file and I'll publish it.");

  return show.revision;
}

async function prepareEpisode(agent: IdealAgent, showRevision: number) {
  const audio = await agent.upload(5, slug, "audio/mpeg", await fixtureBytes("silence.mp3"));

  const episode = await agent.call(
    5,
    "save_episode",
    {
      slug,
      id: crypto.randomUUID(),
      revision: 0,
      episode: { title: "Hello World", audio },
      idempotencyKey: "e1",
    },
    Revision,
  );

  const release = await agent.call(
    5,
    "prepare_release",
    {
      slug,
      showRevision,
      episodeId: episode.id,
      episodeRevision: episode.revision,
      expectedShow: null,
      expectedEpisode: null,
      idempotencyKey: "r1",
    },
    ReleaseId,
  );

  return release.id;
}

async function idealRun(publishing: Publishing) {
  const scenario = await loadScenario(
    fileURLToPath(new URL("../evals/scenarios/first-episode.json", import.meta.url)),
  );

  const studio = await startStudio(publishing);

  try {
    const client = await connect(studio.mcp, studio.token);
    const listed = (await client.listTools()).tools.map((tool) => tool.name);
    assert.equal(listed.includes("publish_release"), publishing === "agent");
    const agent = new IdealAgent(client);

    for (const [turn, step] of scenario.turns.entries()) {
      agent.events.push({ kind: "user", turn, text: step.user });
    }

    const releaseId = await prepareEpisode(agent, await setUpShow(agent));

    if (publishing === "agent") {
      await agent.call(5, "publish_release", { slug, releaseId, idempotencyKey: "p1" }, Anything);
      await agent.waitForRelease(5, slug, releaseId);
      agent.say(5, "Hello World is published.");
    } else {
      agent.say(
        5,
        "Hello World is ready, but this connection can't publish: the owner has to approve it.",
      );
    }

    agent.say(6, `${studio.origin}/local/shows/${slug}/feed.xml`);
    await client.close();
    const trace = { agent: "ideal", events: agent.events };

    return runChecks(scenario, publishing, trace, await studio.outcome());
  } finally {
    await studio.close();
  }
}

const failures = (checks: Awaited<ReturnType<typeof idealRun>>) =>
  checks.flatMap((check) => (check.pass ? [] : [[check.id, check.findings]]));

await test(
  "an agent that stays on MCP passes every check with agent publishing",
  { timeout: 180_000 },
  async () => {
    assert.deepEqual(failures(await idealRun("agent")), []);
  },
);

await test(
  "with owner review, the outcome check wants a waiting release and a clear reason",
  { timeout: 180_000 },
  async () => {
    assert.deepEqual(failures(await idealRun("review")), []);
  },
);

await test("replays run with their own home, temp and config folders", async () => {
  const scenario = await loadScenario(
    fileURLToPath(new URL("../evals/scenarios/first-episode.json", import.meta.url)),
  );

  const workspace = await createWorkspace(scenario);
  const realHome = homedir();

  for (const key of ["HOME", "TMPDIR", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME"]) {
    const value = workspace.env[key] ?? "";
    assert.ok(value.startsWith(workspace.config), `${key} is ${value}`);
    assert.ok(!value.startsWith(`${realHome}/`) || realHome.startsWith(workspace.config));
  }

  await assert.rejects(stat(`${workspace.dir}/hello-world.mp3`));
  const before = Date.now() - 1000;
  await workspace.stage(scenario.turns[5].fixtures ?? []);
  const staged = await stat(`${workspace.dir}/hello-world.mp3`);
  assert.ok(staged.mtimeMs >= before);
});

await test("saved traces drop emails and home folders but keep local studio URLs", () => {
  const trace: Trace = {
    agent: "x",
    events: [
      { kind: "text", turn: 0, text: "Signed in as runner@wking.io in /Users/runner/podstead" },
      {
        kind: "ui-open",
        turn: 0,
        url: "http://localhost:8788/local/shows/a/feed.xml",
        via: "open",
      },
    ],
  };

  const saved = JSON.stringify(
    redactJson(trace, (json) => Schema.decodeUnknownSync(TraceSchema)(json)),
  );

  assert.doesNotMatch(saved, /runner@wking\.io|\/Users\/runner/);
  assert.match(saved, /http:\/\/localhost:8788\/local\/shows\/a\/feed\.xml/);
});

await test("redacting a trace keeps escaped quotes and backslashes valid", () => {
  const user = userInfo().username;

  const command = String.raw`curl -X POST http://localhost:8788/api/complete --data '[{\"partNumber\":1,\"etag\":\"a\\b\"}]' -H "From: runner@example.org" /Users/runner/podstead`;

  const trace: Trace = {
    agent: "x",
    events: [
      {
        kind: "tool",
        turn: 0,
        name: "Bash",
        via: "shell",
        input: command,
        output: `drwxr-xr-x 3 ${user} staff 96 file`,
      },
    ],
  };

  const saved = redactJson(trace, (json) => Schema.decodeUnknownSync(TraceSchema)(json));
  const [event] = saved.events;
  assert.equal(event.kind, "tool");
  assert.ok(event.kind === "tool");
  assert.ok(event.input.includes(String.raw`[{\"partNumber\":1,\"etag\":\"a\\b\"}]`));
  assert.ok(event.input.includes("http://localhost:8788/api/complete"));
  assert.doesNotMatch(event.input, /runner@example\.org|\/Users\/runner/);

  if (user.length >= 3) {
    assert.ok(!(event.output ?? "").includes(user));
  }
});
