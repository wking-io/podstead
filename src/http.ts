import { Effect, Schema } from "effect";
import type { DomainError } from "@podstead/contracts";
import { integrationError } from "./errors";
import { progressLimitedBody, r2Limits, timedR2 } from "./r2-timeouts";
import type { R2Limits } from "./r2-timeouts";

export const json = <T>(value: T, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

export class RequestBodyError extends Schema.TaggedError<RequestBodyError>()("RequestBodyError", {
  status: Schema.Literals([400, 413, 415]),
  message: Schema.String,
}) {}

export const readBytes = Effect.fn(function* (
  stream: ReadableStream<unknown> | null,
  limit: number,
) {
  if (!stream) {
    return null;
  }

  const reader = yield* Effect.acquireRelease(
    Effect.try({ try: () => stream.getReader(), catch: integrationError }),
    (reader) =>
      Effect.tryPromise({ try: () => reader.cancel(), catch: integrationError }).pipe(
        Effect.ignore,
        Effect.andThen(Effect.sync(() => reader.releaseLock())),
      ),
  );

  const chunks: Array<Uint8Array> = [];
  let size = 0;

  while (true) {
    const part = yield* Effect.tryPromise({ try: () => reader.read(), catch: integrationError });

    if (part.done) {
      break;
    }

    const value = yield* Schema.decodeUnknownEffect(Schema.Uint8Array)(part.value);
    size += value.byteLength;

    if (size > limit) {
      return yield* Effect.fail(new RangeError("Body exceeds its byte limit."));
    }

    chunks.push(value);
  }

  const bytes = new Uint8Array(size);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return bytes;
}, Effect.scoped);

export const body = Effect.fn(function* (request: Request, limit: number = 128 * 1024) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return yield* Effect.fail(
      new RequestBodyError({ status: 415, message: "Send application/json." }),
    );
  }

  const bytes = yield* readBytes(request.body, limit).pipe(
    Effect.mapError((error) =>
      error instanceof RangeError
        ? new RequestBodyError({ status: 413, message: "Request is too large." })
        : error,
    ),
  );

  if (!bytes) {
    return yield* Effect.fail(
      new RequestBodyError({ status: 400, message: "Missing request body." }),
    );
  }

  return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json))(
    new TextDecoder().decode(bytes),
  ).pipe(Effect.mapError(() => new RequestBodyError({ status: 400, message: "Invalid JSON." })));
});

export const serveObject = Effect.fn(
  function* (
    request: Request,
    bucket: R2Bucket,
    key: string,
    privateMedia: boolean = false,
    limits: R2Limits = r2Limits,
  ) {
    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response(null, { status: 405 });
    }

    const meta = yield* timedR2(`Checking ${key}`, limits.lookupMs, () => bucket.head(key));

    if (!meta) {
      return new Response("Not published yet", { status: 404 });
    }

    const headers = objectHeaders(meta, privateMedia, key);

    if (request.headers.get("if-none-match") === meta.httpEtag) {
      return new Response(null, { status: 304, headers });
    }

    const range = requestedRange(request, meta);

    if (range === null) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${meta.size}` },
      });
    }

    if (range) {
      headers.set(
        "Content-Range",
        `bytes ${range.offset}-${range.offset + range.length - 1}/${meta.size}`,
      );
    }

    headers.set("Content-Length", String(range ? range.length : meta.size));

    if (request.method === "HEAD") {
      return new Response(null, { headers });
    }

    const object = yield* timedR2(`Opening ${key}`, limits.lookupMs, () =>
      bucket.get(key, { range }),
    );

    return new Response(
      object ? progressLimitedBody(object.body, `Reading ${key}`, limits.chunkMs) : null,
      { status: range ? 206 : 200, headers },
    );
  },
  Effect.catchTag("DomainError", storageUnavailable),
);

function objectHeaders(meta: R2Object, privateMedia: boolean, key: string) {
  const headers = new Headers();
  meta.writeHttpMetadata(headers);
  headers.set("ETag", meta.httpEtag);

  if (privateMedia) {
    headers.set("Cache-Control", "private, no-store");
  }

  if (privateMedia || key.startsWith("media/")) {
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Content-Security-Policy", "sandbox; default-src 'none'");

    if (headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() === "text/html") {
      headers.set("Content-Type", "text/plain; charset=utf-8");
    }
  }

  headers.set("Accept-Ranges", "bytes");

  return headers;
}

const retryAfterSeconds = 10;

function storageUnavailable(error: DomainError) {
  const response = json({ error: error.message }, 503);
  response.headers.set("Retry-After", String(retryAfterSeconds));

  return Effect.succeed(response);
}

function byteRange(raw: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(raw);

  if (!match || (!match[1] && !match[2])) {
    return null;
  }

  const offset = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;

  if (offset >= size || end < offset) {
    return null;
  }

  return { offset, length: end - offset + 1 };
}

function requestedRange(request: Request, meta: R2Object) {
  const raw = request.headers.get("range");

  if (
    !raw ||
    request.method === "HEAD" ||
    (request.headers.has("if-range") && request.headers.get("if-range") !== meta.httpEtag)
  ) {
    return;
  }

  return byteRange(raw, meta.size);
}
