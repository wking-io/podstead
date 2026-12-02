import type { Client } from "@modelcontextprotocol/client";
import { z } from "zod";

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
