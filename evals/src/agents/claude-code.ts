import { Option, Schema } from "effect";
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ToolEvent, TraceEvent } from "../trace.ts";
import { inputText, viaFor } from "../trace.ts";
import type { AgentContext, AgentSession } from "./types.ts";

const TextBlock = Schema.Struct({ type: Schema.Literal("text"), text: Schema.String });

const ToolUse = Schema.Struct({
  type: Schema.Literal("tool_use"),
  id: Schema.String,
  name: Schema.String,
  input: Schema.Json,
});

const ToolResult = Schema.Struct({
  type: Schema.Literal("tool_result"),
  tool_use_id: Schema.String,
  content: Schema.optionalKey(
    Schema.Union([
      Schema.String,
      Schema.Array(Schema.Struct({ type: Schema.String, text: Schema.optionalKey(Schema.String) })),
    ]),
  ),
  is_error: Schema.optionalKey(Schema.Boolean),
});

const Block = Schema.Union([
  TextBlock,
  ToolUse,
  ToolResult,
  Schema.Struct({ type: Schema.String }),
]);

const StreamLine = Schema.Struct({
  type: Schema.String,
  subtype: Schema.optionalKey(Schema.String),
  session_id: Schema.optionalKey(Schema.String),
  message: Schema.optionalKey(
    Schema.Struct({
      content: Schema.optionalKey(Schema.Union([Schema.String, Schema.Array(Block)])),
    }),
  ),
  is_error: Schema.optionalKey(Schema.Boolean),
  result: Schema.optionalKey(Schema.String),
});

type StreamLine = typeof StreamLine.Type;

const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(StreamLine));

const isText = Schema.is(TextBlock);

const isToolUse = Schema.is(ToolUse);

const isToolResult = Schema.is(ToolResult);

const allowedTools = [
  "mcp__podstead",
  "Bash",
  "Read",
  "Write",
  "Edit",
  "Glob",
  "Grep",
  "WebFetch",
  "WebSearch",
];

const resultText = (content: (typeof ToolResult.Type)["content"]) =>
  Schema.is(Schema.String)(content)
    ? content
    : (content ?? []).map((part) => part.text ?? "").join("\n");

class TurnReader {
  readonly events: Array<TraceEvent> = [];
  readonly calls = new Map<string, ToolEvent>();
  session: string | null = null;
  failure: string | null = null;

  constructor(readonly turn: number) {}

  read(raw: string) {
    const decoded = decodeLine(raw);

    if (Option.isSome(decoded)) {
      this.line(decoded.value);
    }
  }

  private line(line: StreamLine) {
    if (line.type === "system" && line.subtype === "init") {
      this.session = line.session_id ?? this.session;
    }

    if (line.type === "result" && line.is_error) {
      this.failure = line.result ?? "the agent reported an error";
    }

    const content = line.message?.content;

    if (content === undefined || Schema.is(Schema.String)(content)) {
      return;
    }

    for (const block of content) {
      this.block(line.type, block);
    }
  }

  private block(source: string, block: typeof Block.Type) {
    if (source === "assistant" && isText(block) && block.text.trim()) {
      this.events.push({ kind: "text", turn: this.turn, text: block.text });
    } else if (source === "assistant" && isToolUse(block)) {
      const event: ToolEvent = {
        kind: "tool",
        turn: this.turn,
        name: block.name,
        via: viaFor(block.name),
        input: inputText(block.input),
      };

      this.calls.set(block.id, event);
      this.events.push(event);
    } else if (source === "user" && isToolResult(block)) {
      const call = this.calls.get(block.tool_use_id);

      if (call) {
        call.output = resultText(block.content);
        call.isError = block.is_error === true;
      }
    }
  }
}

async function runTurn(
  binary: string,
  args: Array<string>,
  context: AgentContext,
  reader: TurnReader,
) {
  const child = spawn(binary, args, {
    cwd: context.workspace.dir,
    env: context.workspace.env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let buffer = "";
  let stderr = "";

  child.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      reader.read(line);
    }
  });

  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  const code = await new Promise<number | null>((resolve) => {
    child.once("close", resolve);
  });

  reader.read(buffer);

  return { code: String(code), stderr };
}

const signInHint = () =>
  process.env.CLAUDE_CODE_OAUTH_TOKEN || process.env.ANTHROPIC_API_KEY
    ? ""
    : "\nReplays run Claude Code with an isolated HOME, so your saved sign-in is not visible. Run `claude setup-token` and export CLAUDE_CODE_OAUTH_TOKEN, or export ANTHROPIC_API_KEY.";

export async function claudeCode(context: AgentContext): Promise<AgentSession> {
  const config = join(context.workspace.config, "mcp.json");

  await writeFile(
    config,
    JSON.stringify({
      mcpServers: {
        podstead: {
          type: "http",
          url: context.studio.mcp,
          headers: { Authorization: `Bearer ${context.studio.token}` },
        },
      },
    }),
  );

  let session: string | null = null;
  const binary = process.env.PODSTEAD_EVAL_CLAUDE ?? "claude";
  const model = context.model ? ["--model", context.model] : [];

  return {
    name: "claude-code",
    async send(turn, text) {
      const args = [
        "-p",
        text,
        "--output-format",
        "stream-json",
        "--verbose",
        "--mcp-config",
        config,
        "--strict-mcp-config",
        "--allowedTools",
        allowedTools.join(","),
        ...(session ? ["--resume", session] : []),
        ...model,
      ];

      const reader = new TurnReader(turn);
      const { code, stderr } = await runTurn(binary, args, context, reader);
      session = reader.session ?? session;

      if (reader.failure !== null && !reader.events.some((event) => event.kind === "tool")) {
        throw new Error(`Claude Code failed on turn ${turn + 1}: ${reader.failure}${signInHint()}`);
      }

      if (code !== "0" && reader.events.length === 0) {
        throw new Error(`claude exited with ${code}: ${stderr.slice(-1000)}`);
      }

      return [...reader.events, ...(await context.workspace.drainUiOpens(turn))];
    },
    async close() {},
  };
}
