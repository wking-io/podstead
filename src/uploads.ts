import { z } from "zod";
import { body, json } from "./http";
import { fail } from "@r2cast/contracts";

const partBytes = 10 * 1024 * 1024;

const maxBytes = 2 * 1024 ** 3;

type UploadSession = {
  bytes: number;
  partBytes: number;
  onInvalidCompletion: () => Promise<void>;
  onCompletionReady: () => Promise<void>;
};

export async function startUpload(
  env: Env,
  slug: string,
  input: { type: "audio/mpeg" | "audio/mp4" | "image/jpeg" | "image/png"; bytes: number },
  agent = false,
) {
  if (input.type.startsWith("image/") && input.bytes > 10 * 1024 ** 2) {
    throw new Error("400:Artwork must be smaller than 10 MiB.");
  }

  const extension = {
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "image/jpeg": "jpg",
    "image/png": "png",
  }[input.type];

  const key = `uploads/${slug}/${crypto.randomUUID()}.${extension}`;

  const upload = await env.PRIVATE.createMultipartUpload(key, {
    httpMetadata: { contentType: input.type },
    customMetadata: { bytes: String(input.bytes) },
  });

  if (agent) {
    await env.PODCASTS.getByName(slug).registerAgentUpload(key, upload.uploadId);
  }

  return { key, uploadId: upload.uploadId, partBytes };
}

export async function uploads(
  request: Request,
  env: Env,
  slug: string,
  action: string,
  url: URL,
  agent = false,
  session?: UploadSession,
) {
  if (action === "" && request.method === "POST") {
    const input = z
      .object({
        type: z.enum(["audio/mpeg", "audio/mp4", "image/jpeg", "image/png"]),
        bytes: z.number().int().positive().max(maxBytes),
      })
      .parse(await body(request));

    if (agent) {
      throw new Error("405:Create agent uploads through MCP.");
    }

    return json(await startUpload(env, slug, input));
  }

  const { key, uploadId } = uploadAddress(url, slug);

  if (agent) {
    await env.PODCASTS.getByName(slug).checkAgentUpload(key, uploadId);
  }

  const upload = env.PRIVATE.resumeMultipartUpload(key, uploadId);

  if (action === "part" && request.method === "PUT") {
    return uploadPart(request, upload, url, session);
  }

  if (action === "complete" && request.method === "POST") {
    return completeUpload(request, env, key, upload, session);
  }

  if (action === "" && request.method === "DELETE") {
    await upload.abort();

    return json({ aborted: true });
  }

  return json({ error: "Not found" }, 404);
}

async function uploadPart(
  request: Request,
  upload: R2MultipartUpload,
  url: URL,
  session?: UploadSession,
) {
  const part = z.coerce
    .number()
    .int()
    .min(1)
    .max(session ? Math.ceil(session.bytes / session.partBytes) : Math.ceil(maxBytes / partBytes))
    .parse(url.searchParams.get("part"));

  const length = Number(request.headers.get("content-length"));

  if (!request.body || !Number.isSafeInteger(length) || length <= 0 || length > partBytes) {
    throw new Error("413:Send a nonempty part of at most 10 MiB with Content-Length.");
  }

  if (
    session &&
    length !== Math.min(session.partBytes, session.bytes - (part - 1) * session.partBytes)
  ) {
    throw fail("Validation", "Upload part size does not match the declared file.");
  }

  let seen = 0;

  const bounded = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;

        if (seen > partBytes) {
          throw new Error("Part exceeds limit");
        }

        controller.enqueue(chunk);
      },
    }),
  );

  // R2 requires a known-length stream. FixedLengthStream also checks truncation.
  const fixed = new FixedLengthStream(length);
  const pumping = bounded.pipeTo(fixed.writable);
  const uploaded = await Promise.all([upload.uploadPart(part, fixed.readable), pumping]);

  return json(uploaded[0]);
}

async function completeUpload(
  request: Request,
  env: Env,
  key: string,
  upload: R2MultipartUpload,
  session?: UploadSession,
) {
  const parts = await completionParts(request, session);
  await session?.onCompletionReady();
  let object = await env.PRIVATE.head(key);

  if (!object) {
    await upload.complete(parts);
    // Production R2 completion responses omit custom/HTTP metadata. Read the
    // persisted object before validating its original size and media type.
    object = await env.PRIVATE.head(key);
  }

  if (!object) {
    throw fail("Storage", "Completed upload is unavailable. Retry completion.");
  }

  const declaredBytes = session ? session.bytes : Number(object.customMetadata?.bytes);

  if (object.size > maxBytes || object.size !== declaredBytes) {
    // Persist a terminal session before deleting the consumed multipart's object.
    // A failed state write leaves the object available for a safe validation retry.
    await session?.onInvalidCompletion();
    await env.PRIVATE.delete(key);
    throw fail("Validation", "Upload size does not match the original file. Start a new upload.");
  }

  return json({ key, bytes: object.size, type: object.httpMetadata?.contentType });
}

async function completionParts(request: Request, session?: UploadSession) {
  const parts = z
    .array(z.object({ partNumber: z.number().int().positive(), etag: z.string().min(1).max(200) }))
    .min(1)
    .max(Math.ceil(maxBytes / partBytes))
    .parse(await body(request));

  if (parts.some((p, i) => p.partNumber !== i + 1)) {
    throw new Error("400:Upload parts must be consecutive and ordered.");
  }

  if (session && parts.length !== Math.ceil(session.bytes / session.partBytes)) {
    throw fail("Validation", "Complete the expected upload parts before finishing the file.");
  }

  return parts;
}

function uploadAddress(url: URL, slug: string) {
  const key = url.searchParams.get("key") ?? "";
  const uploadId = url.searchParams.get("uploadId") ?? "";

  if (
    !new RegExp(`^uploads/${slug}/[a-f0-9-]{36}\\.(mp3|m4a|jpg|png)$`).test(key) ||
    !uploadId ||
    uploadId.length > 4096
  ) {
    throw new Error("400:Invalid upload.");
  }

  return { key, uploadId };
}
