import type { Client } from "@modelcontextprotocol/client";
import { z } from "zod";
import { episodeSchema } from "../src/model";

export const legacyEpisode = episodeSchema.safeExtend({
  id: z.string(),
  guid: z.string(),
  revision: z.number(),
  createdAt: z.string(),
  source: z.enum(["studio", "agent"]).optional(),
  approvedAt: z.string().nullable().optional(),
});

export const legacyDraft = z.object({ episode: legacyEpisode, reviewUrl: z.string() });

export const legacyUpload = z.object({
  key: z.string(),
  uploadId: z.string(),
  partUrl: z.string(),
  completeUrl: z.string(),
});

export function mcpData(response: Awaited<ReturnType<Client["callTool"]>>) {
  const envelope = z
    .object({ content: z.array(z.object({ type: z.string(), text: z.string().optional() })) })
    .parse(response);

  const text = envelope.content.find((item) => item.type === "text")?.text;

  if (!text) {
    throw new Error("Missing MCP text result");
  }

  return z.json().parse(JSON.parse(text));
}
