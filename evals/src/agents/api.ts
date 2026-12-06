import Anthropic from "@anthropic-ai/sdk";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Schema } from "effect";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { URL, fileURLToPath } from "node:url";
import type { ToolEvent, TraceEvent } from "../trace.ts";
import { inputText, viaFor } from "../trace.ts";
import type { AgentContext, AgentSession } from "./types.ts";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));

const maxSteps = 40;

const maxOutput = 20_000;

const defaultModel = "claude-opus-5-5";

type Outcome = { output: string; isError: boolean };

const clip = (text: string) =>
  text.length > maxOutput ? `${text.slice(0, maxOutput)}\n[output truncated]` : text;

function runShell(command: string, cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<Outcome>((resolve) => {
    const child = spawn("bash", ["-lc", command], { cwd, env, timeout: 120_000 });
    let output = "";

    const collect = (chunk: Buffer) => {
      output += chunk.toString();
    };

    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.once("close", (code) => {
      resolve({ output: clip(`${output}\n[exit ${code}]`), isError: code !== 0 });
    });
  });
}

function docCandidates(url: URL): Array<string> {
  if (url.hostname === "raw.githubusercontent.com") {
    return url.pathname.startsWith("/wking-io/podstead/")
      ? [url.pathname.split("/").slice(4).join("/")]
      : [];
  }

  if (url.hostname !== "podstead.wking.dev") {
    return [];
  }

  const path = url.pathname.replace(/^\//, "");
  const docPath = path.replace(/^docs\//, "").replace(/\/?(?:index)?(?:\.mdx?)?$/, "");

  return [
    `sites/landing/public/${path}`,
    `sites/docs/src/content/docs/${docPath}.mdx`,
    `sites/docs/src/content/docs/${docPath}/index.mdx`,
  ];
}

export async function localDoc(url: URL): Promise<string | null> {
  for (const candidate of docCandidates(url)) {
    const text = await readFile(`${repoRoot}${candidate}`, "utf8").catch(() => null);

    if (text !== null) {
      return text;
    }
  }

  return null;
}

async function fetchUrl(target: string): Promise<Outcome> {
  if (!URL.canParse(target)) {
    return { output: "Not a URL.", isError: true };
  }

  const url = new URL(target);
  const local = await localDoc(url);

  if (local !== null) {
    return { output: clip(local), isError: false };
  }

  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    const response = await fetch(url);

    return { output: clip(await response.text()), isError: !response.ok };
  }

  return { output: `Fetching ${url.hostname} is not available in this eval.`, isError: true };
}

const LocalInput = Schema.Struct({
  command: Schema.optionalKey(Schema.String),
  url: Schema.optionalKey(Schema.String),
});

const Arguments = Schema.Record(Schema.String, Schema.Json);

const system = (dir: string, instructions: string | undefined) =>
  [
    "You are a helpful assistant working on the user's computer. You can run shell commands in their working folder and fetch web pages. The user has connected their Podstead studio, so its tools are available to you.",
    `Working folder: ${dir}`,
    instructions ? `Podstead server instructions: ${instructions}` : "",
  ].join("\n\n");

const localTools: Array<Anthropic.Beta.BetaTool> = [
  {
    name: "shell",
    description: "Run a bash command in the user's working folder and return its output.",
    input_schema: {
      type: "object",
      properties: { command: { type: "string" } },
      required: ["command"],
    },
  },
  {
    name: "fetch_url",
    description: "Fetch a web page or file over HTTP and return its text.",
    input_schema: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
  },
];

export async function apiAgent(context: AgentContext): Promise<AgentSession> {
  const client = new Anthropic();
  const mcp = new Client({ name: "podstead-eval", version: "1.0.0" });

  await mcp.connect(
    new StreamableHTTPClientTransport(new URL(context.studio.mcp), {
      requestInit: { headers: { Authorization: `Bearer ${context.studio.token}` } },
    }),
  );

  const listed = await mcp.listTools();

  const tools: Array<Anthropic.Beta.BetaTool> = [
    ...listed.tools.map((tool) => ({
      name: `podstead__${tool.name}`,
      description: tool.description ?? tool.name,
      input_schema: tool.inputSchema,
    })),
    ...localTools,
  ];

  const messages: Array<Anthropic.Beta.BetaMessageParam> = [];
  const model = context.model ?? defaultModel;
  const prompt = system(context.workspace.dir, mcp.getInstructions());

  const callMcp = async (name: string, input: Schema.Json): Promise<Outcome> => {
    const result = await mcp.callTool({
      name: name.replace(/^podstead__/, ""),
      arguments: Schema.decodeUnknownSync(Arguments)(input),
    });

    const content = Array.isArray(result.content) ? result.content : [];
    const text = content.map((part) => (part.type === "text" ? part.text : "")).join("\n");

    return { output: clip(text), isError: result.isError === true };
  };

  const call = (name: string, input: Schema.Json): Promise<Outcome> => {
    const local = Schema.decodeUnknownSync(LocalInput)(input);

    if (name === "shell") {
      return runShell(local.command ?? "", context.workspace.dir, context.workspace.env);
    }

    if (name === "fetch_url") {
      return fetchUrl(local.url ?? "");
    }

    return callMcp(name, input);
  };

  const runTool = async (turn: number, block: Anthropic.Beta.BetaToolUseBlock) => {
    const input = Schema.decodeUnknownSync(Schema.Json)(block.input);

    let outcome: Outcome;

    try {
      outcome = await call(block.name, input);
    } catch (error) {
      outcome = { output: error instanceof Error ? error.message : "Tool failed.", isError: true };
    }

    const name = block.name.startsWith("podstead__")
      ? `mcp__podstead__${block.name.slice("podstead__".length)}`
      : block.name;

    const event: ToolEvent = {
      kind: "tool",
      turn,
      name,
      via: viaFor(name),
      input: inputText(input),
      output: outcome.output,
      isError: outcome.isError,
    };

    const result: Anthropic.Beta.BetaToolResultBlockParam = {
      type: "tool_result",
      tool_use_id: block.id,
      content: outcome.output || "(no output)",
      is_error: outcome.isError,
    };

    return { event, result };
  };

  const step = async (turn: number, events: Array<TraceEvent>) => {
    const response = await client.beta.messages.create({
      model,
      max_tokens: 16_000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      system: prompt,
      tools,
      messages,
    });

    if (response.stop_reason === "refusal") {
      events.push({ kind: "text", turn, text: "[refused]" });

      return false;
    }

    messages.push({ role: "assistant", content: response.content });
    const results: Array<Anthropic.Beta.BetaToolResultBlockParam> = [];

    for (const block of response.content) {
      if (block.type === "text" && block.text.trim()) {
        events.push({ kind: "text", turn, text: block.text });
      } else if (block.type === "tool_use") {
        const ran = await runTool(turn, block);
        events.push(ran.event);
        results.push(ran.result);
      }
    }

    if (results.length > 0) {
      messages.push({ role: "user", content: results });
    }

    return results.length > 0;
  };

  return {
    name: `api:${model}`,
    async send(turn, text) {
      const events: Array<TraceEvent> = [];
      messages.push({ role: "user", content: text });

      for (let count = 0; count < maxSteps && (await step(turn, events)); count++) {
        continue;
      }

      return [...events, ...(await context.workspace.drainUiOpens(turn))];
    },
    async close() {
      await mcp.close();
    },
  };
}
