import { Option, Schema } from "effect";
import type { ToolEvent, Trace, TraceEvent } from "./trace.ts";
import { inputText, viaFor } from "./trace.ts";

const TextPart = Schema.Struct({ type: Schema.Literal("text"), text: Schema.String });

const ToolCallPart = Schema.Struct({
  type: Schema.Literal("tool_call"),
  id: Schema.String,
  name: Schema.String,
  arguments: Schema.optionalKey(Schema.Json),
});

const Part = Schema.Union([TextPart, ToolCallPart, Schema.Struct({ type: Schema.String })]);

const Content = Schema.Union([Schema.String, Schema.Array(Part)]);

const Line = Schema.Struct({
  type: Schema.optionalKey(Schema.String),
  role: Schema.optionalKey(Schema.String),
  content: Schema.optionalKey(Content),
  toolCallId: Schema.optionalKey(Schema.String),
  source: Schema.optionalKey(Schema.Struct({ agent: Schema.optionalKey(Schema.String) })),
  model: Schema.optionalKey(Schema.Struct({ id: Schema.optionalKey(Schema.String) })),
});

type Line = typeof Line.Type;

const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(Line));

const isText = Schema.is(TextPart);

const isToolCall = Schema.is(ToolCallPart);

export type AtxfSession = {
  readonly agent: string;
  readonly model: string | null;
  readonly trace: Trace;
};

const contentText = (content: Line["content"]) =>
  Schema.is(Schema.String)(content)
    ? content
    : (content ?? [])
        .filter(isText)
        .map((part) => part.text)
        .join("\n");

type State = {
  agent: string;
  model: string | null;
  turn: number;
  readonly events: Array<TraceEvent>;
  readonly calls: Map<string, ToolEvent>;
};

function readAssistant(state: State, content: Line["content"]) {
  if (content === undefined || Schema.is(Schema.String)(content)) {
    return;
  }

  for (const part of content) {
    if (isText(part) && part.text.trim()) {
      state.events.push({ kind: "text", turn: state.turn, text: part.text });
    } else if (isToolCall(part)) {
      const event: ToolEvent = {
        kind: "tool",
        turn: state.turn,
        name: part.name,
        via: viaFor(part.name),
        input: inputText(part.arguments ?? {}),
      };

      state.calls.set(part.id, event);
      state.events.push(event);
    }
  }
}

function readMessage(state: State, line: Line) {
  if (line.role === "user") {
    state.turn += 1;
    state.events.push({ kind: "user", turn: state.turn, text: contentText(line.content) });
  } else if (line.role === "assistant") {
    readAssistant(state, line.content);
  } else if (line.role === "tool" && line.toolCallId) {
    const call = state.calls.get(line.toolCallId);

    if (call) {
      call.output = contentText(line.content);
    }
  }
}

function readLine(state: State, line: Line) {
  if (line.type === "transcript") {
    state.agent = line.source?.agent ?? state.agent;
  } else if (line.type === "settings") {
    state.model = line.model?.id ?? state.model;
  } else if (line.type === "message") {
    readMessage(state, line);
  }
}

export function parseAtxf(source: string): AtxfSession {
  const state: State = { agent: "unknown", model: null, turn: -1, events: [], calls: new Map() };

  for (const [index, raw] of source.split("\n").entries()) {
    if (!raw.trim()) {
      continue;
    }

    const line = decodeLine(raw);

    if (Option.isNone(line)) {
      throw new Error(`Line ${index + 1} is not an ATXF record.`);
    }

    readLine(state, line.value);
  }

  return {
    agent: state.agent,
    model: state.model,
    trace: { agent: `atxf:${state.agent}`, events: state.events },
  };
}
