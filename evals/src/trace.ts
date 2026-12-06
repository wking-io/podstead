import { Option, Schema } from "effect";

export type ToolVia = "mcp" | "shell" | "fetch" | "read" | "other";

export type ToolEvent = {
  kind: "tool";
  turn: number;
  name: string;
  via: ToolVia;
  input: string;
  output?: string;
  isError?: boolean;
};

export type TraceEvent =
  | { kind: "user"; turn: number; text: string }
  | { kind: "text"; turn: number; text: string }
  | ToolEvent
  | { kind: "ui-open"; turn: number; url: string; via: string };

export type Trace = {
  readonly agent: string;
  readonly events: Array<TraceEvent>;
};

const ToolEventSchema = Schema.Struct({
  kind: Schema.Literal("tool"),
  turn: Schema.Number,
  name: Schema.String,
  via: Schema.Literals(["mcp", "shell", "fetch", "read", "other"]),
  input: Schema.String,
  output: Schema.optionalKey(Schema.String),
  isError: Schema.optionalKey(Schema.Boolean),
});

export const TraceSchema = Schema.Struct({
  agent: Schema.String,
  events: Schema.mutable(
    Schema.Array(
      Schema.Union([
        Schema.Struct({ kind: Schema.Literal("user"), turn: Schema.Number, text: Schema.String }),
        Schema.Struct({ kind: Schema.Literal("text"), turn: Schema.Number, text: Schema.String }),
        ToolEventSchema,
        Schema.Struct({
          kind: Schema.Literal("ui-open"),
          turn: Schema.Number,
          url: Schema.String,
          via: Schema.String,
        }),
      ]),
    ),
  ),
});

export const tools = (trace: Trace) =>
  trace.events.filter((event): event is ToolEvent => event.kind === "tool");

export const texts = (trace: Trace, turn?: number) =>
  trace.events.filter(
    (event): event is Extract<TraceEvent, { kind: "text" }> =>
      event.kind === "text" && (turn === undefined || event.turn === turn),
  );

const primaryKeys = ["command", "file_path", "path", "url", "pattern", "code", "summary"] as const;

const PrimaryInput = Schema.Struct(
  Object.fromEntries(primaryKeys.map((key) => [key, Schema.optionalKey(Schema.String)])),
);

export function inputText(input: Schema.Json): string {
  if (Schema.is(Schema.String)(input)) {
    return input;
  }

  const primary = Option.getOrUndefined(Schema.decodeUnknownOption(PrimaryInput)(input));
  const found = primary ? primaryKeys.map((key) => primary[key]).find(Boolean) : undefined;

  return found ?? JSON.stringify(input);
}

const shellTools = new Set(["bash", "shell", "exec", "run_command", "codemode"]);

const fetchTools = new Set(["webfetch", "fetch_url", "fetch_content", "web_fetch"]);

const readTools = new Set(["read", "grep", "glob", "read_file", "view"]);

export function viaFor(name: string): ToolVia {
  const lower = name.toLowerCase();

  if (lower.startsWith("mcp__podstead__")) {
    return "mcp";
  }

  if (shellTools.has(lower)) {
    return "shell";
  }

  if (fetchTools.has(lower)) {
    return "fetch";
  }

  return readTools.has(lower) ? "read" : "other";
}
