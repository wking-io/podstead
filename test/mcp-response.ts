import type { Client } from "@modelcontextprotocol/client";
import { Schema } from "effect";
import { episodeSchema } from "../src/model";

export const legacyEpisode = Schema.Struct({
  ...episodeSchema.fields,
  id: Schema.String,
  guid: Schema.String,
  revision: Schema.Number,
  createdAt: Schema.String,
  source: Schema.optionalKey(Schema.Literals(["studio", "agent"])),
  approvedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

export const legacyDraft = Schema.Struct({ episode: legacyEpisode, reviewUrl: Schema.String });

export const legacyUpload = Schema.Struct({
  key: Schema.String,
  uploadId: Schema.String,
  partUrl: Schema.String,
  completeUrl: Schema.String,
});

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
