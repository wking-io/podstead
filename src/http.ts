import { Schema } from "effect";

export const json = <T>(value: T, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

export class RequestBodyError extends Error {
  constructor(
    readonly status: 400 | 413 | 415,
    message: string,
  ) {
    super(message);
  }
}

/** Read a bounded binary stream; callers own the protocol-specific error response. */
export async function readBytes(stream: Request["body"], limit: number) {
  if (!stream) {
    return null;
  }

  const reader = stream.getReader();
  const chunks: Array<Uint8Array> = [];
  let size = 0;

  try {
    while (true) {
      const part = await reader.read();

      if (part.done) {
        break;
      }

      const value = Schema.decodeUnknownSync(Schema.Uint8Array)(part.value);
      size += value.byteLength;

      if (size > limit) {
        const overflow = new RangeError("Body exceeds its byte limit.");

        try {
          await reader.cancel();
        } catch (error) {
          overflow.cause = error;
        }

        throw overflow;
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return bytes;
}

export async function body(request: Request, limit = 128 * 1024): Promise<Schema.Json> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new RequestBodyError(415, "Send application/json.");
  }

  let bytes;

  try {
    bytes = await readBytes(request.body, limit);
  } catch (error) {
    if (error instanceof RangeError) {
      throw new RequestBodyError(413, "Request is too large.");
    }

    throw error;
  }

  if (!bytes) {
    throw new RequestBodyError(400, "Missing request body.");
  }

  try {
    return Schema.decodeUnknownSync(Schema.Json)(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    throw new RequestBodyError(400, "Invalid JSON.");
  }
}

export async function serveObject(
  request: Request,
  bucket: R2Bucket,
  key: string,
  privateMedia = false,
) {
  if (!["GET", "HEAD"].includes(request.method)) {
    return new Response(null, { status: 405 });
  }

  const meta = await bucket.head(key);

  if (!meta) {
    return new Response("Not published yet", { status: 404 });
  }

  const headers = new Headers();
  meta.writeHttpMetadata(headers);
  headers.set("ETag", meta.httpEtag);

  if (privateMedia) {
    headers.set("Cache-Control", "private, no-store");
  }

  headers.set("Accept-Ranges", "bytes");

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

  const object = await bucket.get(key, { range });

  return new Response(object?.body, { status: range ? 206 : 200, headers });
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
