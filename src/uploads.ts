import { Effect, Exit, Schema } from "effect";
import { body, json, RequestBodyError } from "./http";
import {
  fail,
  integer,
  MediaType,
  mediaExtensions,
  mediaKind,
  transcriptMaxBytes,
  artworkMaxBytes,
  assetMaxBytes,
  formatFileSize,
  uploadKeyPattern,
} from "@podstead/contracts";
import { integrationError } from "./errors";
import { r2Limits, timedR2 } from "./r2-timeouts";

const partBytes = 10 * 1000 ** 2;

type UploadSession = {
  bytes: number;
  partBytes: number;
  onInvalidCompletion: () => Effect.Effect<void, Error>;
  onCompletionReady: () => Effect.Effect<void, Error>;
};

const UploadInput = Schema.Struct({ type: MediaType, bytes: integer(1, assetMaxBytes) });

const Parts = Schema.mutable(
  Schema.Array(
    Schema.Struct({
      partNumber: integer(1),
      etag: Schema.String.check(Schema.isBetweenLength(1, 200)),
    }),
  ).check(Schema.isBetweenLength(1, Math.ceil(assetMaxBytes / partBytes))),
);

export const startUpload = Effect.fn(function* (
  env: Env,
  slug: string,
  input: typeof UploadInput.Type,
) {
  const kind = mediaKind(input.type);

  if (kind === "image" && input.bytes > artworkMaxBytes) {
    return yield* fail(
      "Validation",
      `Artwork must be ${formatFileSize(artworkMaxBytes)} or smaller.`,
    );
  }

  if (kind === "transcript" && input.bytes > transcriptMaxBytes) {
    return yield* fail(
      "Validation",
      `Transcripts must be ${formatFileSize(transcriptMaxBytes)} or smaller.`,
    );
  }

  const key = `uploads/${slug}/${crypto.randomUUID()}.${mediaExtensions[input.type]}`;

  return yield* Effect.acquireUseRelease(
    Effect.tryPromise({
      try: () =>
        env.PRIVATE.createMultipartUpload(key, {
          httpMetadata: { contentType: input.type },
          customMetadata: { bytes: String(input.bytes) },
        }),
      catch: integrationError,
    }),
    (upload) => Effect.succeed({ key, uploadId: upload.uploadId, partBytes }),
    (upload, exit) =>
      Exit.isFailure(exit)
        ? Effect.tryPromise({ try: () => upload.abort(), catch: integrationError }).pipe(
            Effect.orDie,
          )
        : Effect.void,
  );
});

export const uploads = Effect.fn(function* (
  request: Request,
  env: Env,
  slug: string,
  action: string,
  url: URL,
  session: UploadSession,
) {
  const { key, uploadId } = yield* Effect.try({
    try: () => uploadAddress(url, slug),
    catch: integrationError,
  });

  const upload = env.PRIVATE.resumeMultipartUpload(key, uploadId);

  if (action === "part" && request.method === "PUT") {
    return yield* uploadPart(request, upload, url, session);
  }

  if (action === "complete" && request.method === "POST") {
    return yield* completeUpload(request, env, key, upload, session);
  }

  if (action === "" && request.method === "DELETE") {
    yield* Effect.uninterruptible(
      timedR2(`Cancelling upload ${key}`, r2Limits.writeMs, () => upload.abort()),
    );

    return json({ aborted: true });
  }

  return json({ error: "Not found" }, 404);
});

const uploadPart = Effect.fn(function* (
  request: Request,
  upload: R2MultipartUpload,
  url: URL,
  session: UploadSession,
) {
  const part = yield* Schema.decodeUnknownEffect(
    integer(1, Math.ceil(session.bytes / session.partBytes)),
  )(Number(url.searchParams.get("part")));

  const length = Number(request.headers.get("content-length"));

  if (!request.body || !Number.isSafeInteger(length) || length <= 0 || length > partBytes) {
    return yield* Effect.fail(
      new RequestBodyError({
        status: 413,
        message: `Send a nonempty part of at most ${formatFileSize(partBytes)} with Content-Length.`,
      }),
    );
  }

  if (length !== Math.min(session.partBytes, session.bytes - (part - 1) * session.partBytes)) {
    return yield* fail("Validation", "Upload part size does not match the declared file.");
  }

  let seen = 0;

  const controller = yield* Effect.acquireRelease(
    Effect.sync(() => new AbortController()),
    (controller) => Effect.sync(() => controller.abort()),
  );

  const bounded = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, output) {
        seen += chunk.byteLength;

        if (seen > partBytes) {
          throw fail("Validation", "Part exceeds limit");
        }

        output.enqueue(chunk);
      },
    }),
    { signal: controller.signal },
  );

  const fixed = new FixedLengthStream(length);

  const [uploaded] = yield* Effect.all(
    [
      Effect.uninterruptible(
        Effect.tryPromise({
          try: () => upload.uploadPart(part, fixed.readable),
          catch: integrationError,
        }),
      ),
      Effect.tryPromise({
        try: (signal) => bounded.pipeTo(fixed.writable, { signal }),
        catch: integrationError,
      }),
    ],
    { concurrency: "unbounded" },
  );

  return json(uploaded);
}, Effect.scoped);

const completeUpload = Effect.fn(function* (
  request: Request,
  env: Env,
  key: string,
  upload: R2MultipartUpload,
  session: UploadSession,
) {
  const parts = yield* completionParts(request, session);

  yield* session.onCompletionReady();

  let object = yield* timedR2(`Checking upload ${key}`, r2Limits.lookupMs, () =>
    env.PRIVATE.head(key),
  );

  if (!object) {
    yield* Effect.uninterruptible(
      timedR2(`Finishing upload ${key}`, r2Limits.commitMs, () => upload.complete(parts)),
    );
    object = yield* timedR2(`Checking upload ${key}`, r2Limits.lookupMs, () =>
      env.PRIVATE.head(key),
    );
  }

  if (!object) {
    return yield* fail("Storage", "Completed upload is unavailable. Retry completion.");
  }

  const declaredBytes = session.bytes;

  if (object.size > assetMaxBytes || object.size !== declaredBytes) {
    yield* session.onInvalidCompletion();

    yield* Effect.uninterruptible(
      timedR2(`Removing upload ${key}`, r2Limits.writeMs, () => env.PRIVATE.delete(key)),
    );

    return yield* fail(
      "Validation",
      "Upload size does not match the original file. Start a new upload.",
    );
  }

  return json({ key, bytes: object.size, type: object.httpMetadata?.contentType });
});

const completionParts = Effect.fn(function* (request: Request, session: UploadSession) {
  const parts = yield* Schema.decodeUnknownEffect(Parts)(yield* body(request));

  if (parts.some((part, index) => part.partNumber !== index + 1)) {
    return yield* fail("Validation", "Upload parts must be consecutive and ordered.");
  }

  if (parts.length !== Math.ceil(session.bytes / session.partBytes)) {
    return yield* fail(
      "Validation",
      "Complete the expected upload parts before finishing the file.",
    );
  }

  return parts;
});

function uploadAddress(url: URL, slug: string) {
  const key = url.searchParams.get("key") ?? "";
  const uploadId = url.searchParams.get("uploadId") ?? "";

  if (!uploadKeyPattern(slug).test(key) || !uploadId || uploadId.length > 4096) {
    throw fail("Validation", "Invalid upload.");
  }

  return { key, uploadId };
}
