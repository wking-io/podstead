import { env, exports } from "cloudflare:workers";
import { reset } from "cloudflare:test";
import { afterEach, expect, it, assert } from "vitest";

afterEach(reset);

it("supports HEAD, byte ranges, suffix ranges, ETags, and invalid-range responses", async () => {
  await env.PUBLIC.put("media/audio.mp3", "0123456789", {
    httpMetadata: { contentType: "audio/mpeg" },
  });
  const url = "http://localhost:8787/local/media/audio.mp3";
  const head = await exports.default.fetch(url, { method: "HEAD" });
  expect(head.headers.get("Content-Length")).toBe("10");
  expect(await head.text()).toBe("");
  const range = await exports.default.fetch(url, { headers: { Range: "bytes=2-5" } });
  expect(range.status).toBe(206);
  expect(range.headers.get("Content-Range")).toBe("bytes 2-5/10");
  expect(await range.text()).toBe("2345");
  expect(await (await exports.default.fetch(url, { headers: { Range: "bytes=-3" } })).text()).toBe(
    "789",
  );
  expect((await exports.default.fetch(url, { headers: { Range: "bytes=20-30" } })).status).toBe(
    416,
  );
  const etag = head.headers.get("ETag");
  assert.ok(etag);
  expect(
    (
      await exports.default.fetch(url, {
        headers: { "If-None-Match": etag },
      })
    ).status,
  ).toBe(304);
});
