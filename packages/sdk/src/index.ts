import { Context, Effect, Layer, Option, Result, Schema } from "effect";
import { DomainError, ErrorCode, fail, operations, outputs, Asset } from "@podstead/contracts";
import type { EncodedInput, Input, Operation, Output } from "@podstead/contracts";

export * from "@podstead/contracts";

export class Transport extends Context.Service<
  Transport,
  {
    request: (
      operation: Operation,
      input: Input<Operation>,
    ) => Effect.Effect<Schema.Json, DomainError>;
    binary: (
      url: string,
      method: "PUT" | "POST" | "DELETE",
      body?: Blob | string,
    ) => Effect.Effect<Schema.Json, DomainError>;
  }
>()("podstead/Transport") {}

export type ConnectionHeaders =
  | Readonly<Record<string, string>>
  | (() => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>);

export type Connection = {
  url: string;
  headers?: ConnectionHeaders;
  fetch?: typeof globalThis.fetch;
};

export type UploadProgressEvent = {
  readonly completedParts: number;
  readonly totalParts: number;
  readonly uploadedBytes: number;
  readonly totalBytes: number;
  readonly partNumber: number;
};

export type UploadOptions = {
  readonly onProgress?: (progress: UploadProgressEvent) => void;
  readonly signal?: AbortSignal;
  readonly maxPartAttempts?: number;
  readonly retryDelayMs?: number;
};

const parseOrigin = Effect.fn(function* (raw: string) {
  const base = yield* Effect.try({
    try: () => new URL(raw),
    catch: () => fail("Validation", "Use an HTTPS origin, or loopback HTTP for local development."),
  });

  if (
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash ||
    (base.protocol !== "https:" &&
      !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)))
  ) {
    return yield* fail(
      "Validation",
      "Use an HTTPS origin, or loopback HTTP for local development.",
    );
  }

  return base;
});

const isHeaderRecord = Schema.is(Schema.Record(Schema.String, Schema.String));

const resolveHeaders = Effect.fn(function* (headers?: ConnectionHeaders) {
  if (!headers) {
    return {};
  }

  if (isHeaderRecord(headers)) {
    return headers;
  }

  return yield* Effect.tryPromise({
    try: () => Promise.resolve(headers()),
    catch: () => fail("Transport", "Could not resolve request headers."),
  });
});

export function httpTransport(connection: Connection) {
  const fetcher = connection.fetch ?? globalThis.fetch;

  const send = Effect.fn(function* (url: string, method: string, body?: Blob | string) {
    const base = yield* parseOrigin(connection.url);

    const target = yield* Effect.try({
      try: () => new URL(url),
      catch: () => fail("Transport", "Invalid API URL."),
    });

    if (target.origin !== base.origin) {
      return yield* fail("Transport", "Refusing to send credentials to another origin.");
    }

    const extraHeaders = yield* resolveHeaders(connection.headers);
    const headers = new Headers({ Origin: base.origin, ...extraHeaders });

    if (Schema.is(Schema.String)(body) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const controller = yield* Effect.acquireRelease(
      Effect.sync(() => new AbortController()),
      (controller) => Effect.sync(() => controller.abort()),
    );

    const response = yield* Effect.tryPromise({
      try: () =>
        fetcher(url, { method, signal: controller.signal, redirect: "error", headers, body }),
      catch: () => fail("Transport", "Network request failed or was interrupted."),
    });

    if (!response.headers.get("content-type")?.includes("application/json")) {
      yield* Effect.tryPromise({
        try: () => response.body?.cancel() ?? Promise.resolve(),
        catch: () => fail("Transport", "Cannot close the response body."),
      }).pipe(Effect.ignore);

      return yield* fail("Transport", "Expected JSON. Check authentication and the API origin.");
    }

    const bodyValue = yield* Effect.tryPromise({
      try: () => response.json(),
      catch: () => fail("Transport", "Network response failed or was interrupted."),
    });

    const result = yield* Schema.decodeUnknownEffect(Schema.JsonObject)(bodyValue).pipe(
      Effect.mapError(() => fail("Transport", "Invalid JSON response.")),
    );

    if (!response.ok || result.error) {
      return yield* Option.match(
        Schema.decodeUnknownOption(
          Schema.Struct({ code: ErrorCode, message: Schema.String, retryable: Schema.Boolean }),
        )(result.error),
        {
          onSome: (details) => new DomainError(details),
          onNone: () =>
            fail(
              "Transport",
              `Request failed (${response.status}). Retry with the original idempotency key.`,
            ),
        },
      );
    }

    return "value" in result ? result.value : result;
  }, Effect.scoped);

  return Layer.succeed(Transport, {
    request: (op, input) =>
      parseOrigin(connection.url).pipe(
        Effect.flatMap((base) =>
          send(`${base.origin}/api/v1/${op}`, "POST", JSON.stringify(input)),
        ),
      ),
    binary: send,
  });
}

const responseSchemas: { [K in Operation]: Schema.Decoder<Output<K>> } = outputs;

export function call<K extends Operation>(
  operation: K,
  input: EncodedInput<K>,
): Effect.Effect<Output<K>, DomainError, Transport> {
  return Effect.gen(function* () {
    const decoded = yield* Schema.decodeUnknownEffect(operations[operation].input, {
      onExcessProperty: "error",
    })(input).pipe(Effect.mapError((e) => fail("Validation", e.message)));

    const transport = yield* Transport;
    const result = yield* transport.request(operation, decoded);

    return yield* Schema.decodeUnknownEffect(responseSchemas[operation])(result).pipe(
      Effect.mapError((e) => fail("Transport", `Invalid server response: ${e.message}`)),
    );
  });
}

export type UploadSource = {
  readonly size: number;
  slice(start: number, end: number): Blob | Effect.Effect<Blob, DomainError>;
};

const mimeAliases = new Map<string, Asset["type"]>([
  ["audio/mpeg", "audio/mpeg"],
  ["audio/mp3", "audio/mpeg"],
  ["audio/mp4", "audio/mp4"],
  ["audio/x-m4a", "audio/mp4"],
  ["audio/m4a", "audio/mp4"],
  ["image/jpeg", "image/jpeg"],
  ["image/jpg", "image/jpeg"],
  ["image/png", "image/png"],
]);

const extensionTypes = new Map<string, Asset["type"]>([
  [".mp3", "audio/mpeg"],
  [".m4a", "audio/mp4"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
]);

export function resolveMediaType(file: {
  readonly name?: string;
  readonly type?: string;
}): Asset["type"] | undefined {
  const normalized = file.type?.split(";")[0]?.trim().toLowerCase() ?? "";
  const matched = mimeAliases.get(normalized);

  if (matched) {
    return matched;
  }

  if (normalized && normalized !== "application/octet-stream") {
    return undefined;
  }

  const name = file.name?.toLowerCase() ?? "";
  const dot = name.lastIndexOf(".");

  return dot >= 0 ? extensionTypes.get(name.slice(dot)) : undefined;
}

export function createClient(connection: Connection) {
  const layer = httpTransport(connection);

  return {
    call: <K extends Operation>(name: K, input: EncodedInput<K>) =>
      call(name, input).pipe(Effect.provide(layer)),
    upload: (
      slug: string,
      blob: UploadSource,
      type: Asset["type"],
      idempotencyKey: string,
      options?: UploadOptions,
    ) => upload(slug, blob, type, idempotencyKey, options).pipe(Effect.provide(layer)),
  };
}

export function toOperationClient(client: ReturnType<typeof createClient>) {
  return {
    call: <K extends Operation>(name: K, input: EncodedInput<K>) =>
      Effect.runPromise(client.call(name, input)),
    upload: (slug: string, file: File, key: string, options?: UploadOptions) => {
      const type = resolveMediaType(file);

      if (!type) {
        return Promise.reject(fail("Validation", "Use MP3, M4A, PNG, or JPEG."));
      }

      return Effect.runPromise(client.upload(slug, file, type, key, options));
    },
  };
}

function validPartReceipts(session: Output<"prepare_upload">) {
  const numbers = new Set(session.parts.map((part) => part.partNumber));
  const total = Math.ceil(session.bytes / session.partBytes);

  return (
    numbers.size === session.parts.length &&
    session.parts.every((part) => part.partNumber <= total && part.etag.length > 0)
  );
}

type UploadProgress = {
  session: Output<"prepare_upload">;
  parts: ReadonlyArray<{ partNumber: number; etag: string }>;
};

type UploadState =
  | (UploadProgress & { kind: "sending"; partNumber: number })
  | (UploadProgress & { kind: "completing" })
  | { kind: "completed"; asset: Asset };

function nextUpload(progress: UploadProgress): UploadState {
  const count = Math.ceil(progress.session.bytes / progress.session.partBytes);

  for (let partNumber = 1; partNumber <= count; partNumber++) {
    if (!progress.parts.some((part) => part.partNumber === partNumber)) {
      return { ...progress, kind: "sending", partNumber };
    }
  }

  return { ...progress, kind: "completing" };
}

function sendUploadPart(state: Extract<UploadState, { kind: "sending" }>, blob: UploadSource) {
  return Effect.gen(function* () {
    const transport = yield* Transport;
    const { session, partNumber } = state;
    const offset = (partNumber - 1) * session.partBytes;

    const read = yield* Effect.try({
      try: () => blob.slice(offset, offset + session.partBytes),
      catch: () =>
        fail(
          "Transport",
          "Could not read upload source. Check that the original file is unchanged.",
        ),
    });

    const chunk = Effect.isEffect(read) ? yield* read : read;

    const value = yield* transport.binary(`${session.partUrl}&part=${partNumber}`, "PUT", chunk);

    const part = yield* Schema.decodeUnknownEffect(
      Schema.Struct({
        partNumber: Schema.Literal(partNumber),
        etag: Schema.String.check(Schema.isMinLength(1)),
      }),
    )(value).pipe(
      Effect.mapError(
        () =>
          new DomainError({
            code: "Transport",
            message: "Invalid upload part receipt.",
            retryable: false,
          }),
      ),
    );

    return nextUpload({ session, parts: [...state.parts, part] });
  });
}

function sendPartWithRetry(
  state: Extract<UploadState, { kind: "sending" }>,
  blob: UploadSource,
  maxAttempts: number,
  retryDelayMs: number,
): Effect.Effect<UploadState, DomainError, Transport> {
  return Effect.gen(function* () {
    const attempts = Math.max(1, maxAttempts);

    for (let attempt = 1; attempt <= attempts; attempt++) {
      const outcome = yield* Effect.result(sendUploadPart(state, blob));

      if (Result.isSuccess(outcome)) {
        return outcome.success;
      }

      if (!outcome.failure.retryable || attempt >= attempts) {
        return yield* Effect.fail(outcome.failure);
      }

      if (retryDelayMs > 0) {
        yield* Effect.sleep(retryDelayMs * 2 ** (attempt - 1));
      }
    }

    return yield* fail("Transport", "Upload part failed.");
  });
}

function completeClientUpload(state: Extract<UploadState, { kind: "completing" }>) {
  return Effect.gen(function* () {
    const transport = yield* Transport;

    const value = yield* transport.binary(
      state.session.completeUrl,
      "POST",
      JSON.stringify([...state.parts].sort((a, b) => a.partNumber - b.partNumber)),
    );

    const asset = yield* Schema.decodeUnknownEffect(Asset)(value).pipe(
      Effect.mapError(() => fail("Transport", "Invalid completion receipt.")),
    );

    if (
      asset.key !== state.session.key ||
      asset.bytes !== state.session.bytes ||
      asset.type !== state.session.type
    ) {
      return yield* fail("Transport", "Completion receipt does not match the upload.");
    }

    return { kind: "completed" as const, asset };
  });
}

function withSignal<A, R>(
  effect: Effect.Effect<A, DomainError, R>,
  signal?: AbortSignal,
): Effect.Effect<A, DomainError, R> {
  if (!signal) {
    return effect;
  }

  const cancelled = new DomainError({
    code: "Transport",
    message: "Upload was cancelled.",
    retryable: false,
  });

  if (signal.aborted) {
    return Effect.fail(cancelled);
  }

  const onAbort = Effect.callback<never, DomainError>((resume) => {
    const abort = () => resume(Effect.fail(cancelled));
    signal.addEventListener("abort", abort, { once: true });

    return Effect.sync(() => {
      signal.removeEventListener("abort", abort);
    });
  });

  return Effect.raceFirst(effect, onAbort);
}

function reportProgress(
  session: Output<"prepare_upload">,
  completedParts: number,
  partNumber: number,
  onProgress?: (progress: UploadProgressEvent) => void,
) {
  if (!onProgress) {
    return;
  }

  const totalParts = Math.ceil(session.bytes / session.partBytes);
  const uploadedBytes = Math.min(session.bytes, completedParts * session.partBytes);
  onProgress({
    completedParts,
    totalParts,
    uploadedBytes,
    totalBytes: session.bytes,
    partNumber,
  });
}

export function upload(
  slug: string,
  blob: UploadSource,
  type: Asset["type"],
  idempotencyKey: string,
  options?: UploadOptions,
) {
  const maxPartAttempts = options?.maxPartAttempts ?? 3;
  const retryDelayMs = options?.retryDelayMs ?? 250;

  const program = Effect.gen(function* () {
    const session = yield* call("prepare_upload", { slug, type, bytes: blob.size, idempotencyKey });

    if (session.bytes !== blob.size || session.type !== type) {
      return yield* fail("Transport", "Upload session does not match the source.");
    }

    if (session.state === "aborted") {
      return yield* fail("Conflict", "Upload was aborted. Start with a new idempotency key.");
    }

    if (session.state === "completed") {
      return { key: session.key, bytes: session.bytes, type: session.type };
    }

    if (!validPartReceipts(session)) {
      return yield* fail("Transport", "Invalid saved upload part receipts.");
    }

    let state = nextUpload({ session, parts: session.parts });

    while (state.kind !== "completed") {
      switch (state.kind) {
        case "sending": {
          const partNumber = state.partNumber;
          const next = yield* sendPartWithRetry(state, blob, maxPartAttempts, retryDelayMs);
          const completedParts = next.kind === "completed" ? 0 : next.parts.length;

          reportProgress(session, completedParts, partNumber, options?.onProgress);

          state = next;
          break;
        }

        case "completing":
          state = yield* completeClientUpload(state);
          break;
      }
    }

    return state.asset;
  });

  return withSignal(program, options?.signal);
}
