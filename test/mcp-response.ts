import type { Client } from "@modelcontextprotocol/client";
import { Schema } from "effect";

export function mcpData(response: Awaited<ReturnType<Client["callTool"]>>) {
  const envelope = Schema.decodeUnknownSync(
    Schema.Struct({
      content: Schema.Array(
        Schema.Struct({ type: Schema.String, text: Schema.optionalKey(Schema.String) }),
      ),
    }),
  )(response);

  const text = envelope.content.find((item) => item.type === "text")?.text;

  if (!text) {
    throw new Error("Missing MCP text result");
  }

  return Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(text);
}
