import { env, exports } from "cloudflare:workers";
import { reset } from "cloudflare:test";
import { Effect } from "effect";
import { afterEach, expect, it } from "vitest";
import { publishEpisode } from "docs-snippet:agents/sdk.mdx#publish-episode.ts";
import { createClient } from "../packages/sdk/src/index";
import { publishedText } from "./published";

afterEach(reset);

it("runs the SDK guide's publish example against the worker", async () => {
  const slug = "sdk-guide";

  const client = createClient({
    url: "http://localhost:8787",
    headers: { Origin: "http://localhost:8787" },
    fetch: (input, init) => exports.default.fetch(input, { ...init, redirect: "manual" }),
  });

  const cover = { key: `uploads/${slug}/${crypto.randomUUID()}.png`, type: "image/png", bytes: 5 };
  await env.PRIVATE.put(cover.key, "image", { httpMetadata: { contentType: cover.type } });
  await Effect.runPromise(
    client.call("create_podcast", { slug, title: "SDK guide", idempotencyKey: "create" }),
  );
  await Effect.runPromise(
    client.call("save_podcast", {
      slug,
      revision: 1,
      show: {
        description: "Guide show",
        author: "Owner",
        email: "owner@example.com",
        cover: { key: cover.key, type: "image/png", bytes: 5 },
      },
      idempotencyKey: "show",
    }),
  );

  const release = await Effect.runPromise(
    publishEpisode(client, slug, new Blob(["ID3audio"], { type: "audio/mpeg" })),
  );

  expect(release.status).toBe("completed");
  expect(await publishedText(`shows/${slug}/feed.xml`)).toContain("Episode 1");
});
