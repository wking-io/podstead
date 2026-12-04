import { env, exports } from "cloudflare:workers";
import { reset } from "cloudflare:test";
import { Effect } from "effect";
import { afterEach, expect, it, assert, vi } from "vitest";
import { serveObject } from "../src/http";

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

it("answers a stalled public read with a retryable 503", async () => {
  const stall = vi.spyOn(env.PUBLIC, "head").mockReturnValue(new Promise(() => {}));

  try {
    const response = await Effect.runPromise(
      serveObject(
        new Request("http://localhost:8787/local/media/audio.mp3"),
        env.PUBLIC,
        "media/audio.mp3",
        false,
        { lookupMs: 100, writeMs: 100, chunkMs: 100, commitMs: 100 },
      ),
    );

    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("10");
    expect(await response.json()).toEqual({
      error: "Checking media/audio.mp3 did not respond within 100 ms.",
    });
  } finally {
    stall.mockRestore();
  }
});

it("serves private and same-origin public HTML transcripts as inert text", async () => {
  const body = "<p>Transcript</p>";
  const request = new Request("http://localhost:8787/preview");

  for (const [key, privateMedia] of [
    ["uploads/show/file.html", true],
    ["media/show/file.html", false],
  ] as const) {
    const bucket = privateMedia ? env.PRIVATE : env.PUBLIC;
    await bucket.put(key, body, { httpMetadata: { contentType: "text/html; charset=UTF-8" } });
    const response = await Effect.runPromise(serveObject(request, bucket, key, privateMedia));
    expect(response.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Security-Policy")).toContain("sandbox");
    expect(await response.text()).toBe(body);
  }

  const page = "shows/show/index.html";
  await env.PUBLIC.put(page, body, { httpMetadata: { contentType: "text/html" } });
  expect(
    (await Effect.runPromise(serveObject(request, env.PUBLIC, page))).headers.get("content-type"),
  ).toBe("text/html");
});
