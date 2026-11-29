import { env } from "cloudflare:workers";
import { assert } from "vitest";

export async function publishedText(key: string) {
  const object = await env.PUBLIC.get(key);
  assert.ok(object, `Expected published object: ${key}`);

  return object.text();
}
