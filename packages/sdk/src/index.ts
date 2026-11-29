import { Context, Effect, Layer, Option, Schema } from "effect";
import { DomainError, ErrorCode, fail, operations, outputs, Asset } from "@r2cast/contracts";
import type { EncodedInput, Input, Operation, Output } from "@r2cast/contracts";

export * from "@r2cast/contracts";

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
>()("r2cast/Transport") {}

export type Connection = {
  url: string;
  headers?: Readonly<Record<string, string>>;
  fetch?: typeof globalThis.fetch;
};

export function httpTransport(connection: Connection) {
  const base = new URL(connection.url);

  if (
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash ||
    (base.protocol !== "https:" &&
      !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)))
  ) {
    throw fail("Validation", "Use an HTTPS origin, or loopback HTTP for local development.");
  }

  const fetcher = connection.fetch ?? globalThis.fetch;

  const send = (url: string, method: string, body?: Blob | string) =>
    Effect.tryPromise({
      try: async (signal) => {
        if (new URL(url).origin !== base.origin) {
          throw fail("Transport", "Refusing to send credentials to another origin.");
        }

        const headers = new Headers({ Origin: base.origin, ...connection.headers });

        if (Schema.is(Schema.String)(body) && !headers.has("Content-Type")) {
          headers.set("Content-Type", "application/json");
        }

        const response = await fetcher(url, {
          method,
          signal,
          redirect: "error",
          headers,
          body,
        });

        if (!response.headers.get("content-type")?.includes("application/json")) {
          throw fail("Transport", "Expected JSON. Check authentication and the API origin.");
        }

        const result = Schema.decodeUnknownSync(Schema.JsonObject)(await response.json());

        if (!response.ok || result.error) {
          throw Option.match(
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
      },
      catch: (error) =>
        error instanceof DomainError
          ? error
          : fail("Transport", "Network request failed or was interrupted."),
    });

  return Layer.succeed(Transport, {
    request: (op, input) => send(`${base.origin}/api/v1/${op}`, "POST", JSON.stringify(input)),
    binary: send,
  });
}

export function call<K extends Operation>(
  operation: K,
  input: EncodedInput<K>,
): Effect.Effect<Output<K>, DomainError, Transport> {
  // SAFETY: outputs[operation] decodes the response into exactly Output<K>; TypeScript loses that key/schema correlation in the generic generator.
  return Effect.gen(function* () {
    const decoded = yield* Schema.decodeUnknownEffect(operations[operation].input, {
      onExcessProperty: "error",
    })(input).pipe(Effect.mapError((e) => fail("Validation", e.message)));

    const transport = yield* Transport;
    const result = yield* transport.request(operation, decoded);

    return yield* Schema.decodeUnknownEffect(outputs[operation])(result).pipe(
      Effect.mapError((e) => fail("Transport", `Invalid server response: ${e.message}`)),
    );
  }) as Effect.Effect<Output<K>, DomainError, Transport>;
}

export type UploadSource = {
  readonly size: number;
  slice(start: number, end: number): Blob | Promise<Blob>;
};

export function createClient(connection: Connection) {
  const layer = httpTransport(connection);

  return {
    call: <K extends Operation>(name: K, input: EncodedInput<K>) =>
      call(name, input).pipe(Effect.provide(layer)),
    upload: (slug: string, blob: UploadSource, type: Asset["type"], idempotencyKey: string) =>
      upload(slug, blob, type, idempotencyKey).pipe(Effect.provide(layer)),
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

    const chunk = yield* Effect.tryPromise({
      try: () => Promise.resolve(blob.slice(offset, offset + session.partBytes)),
      catch: () =>
        fail(
          "Transport",
          "Could not read upload source. Check that the original file is unchanged.",
        ),
    });

    const value = yield* transport.binary(`${session.partUrl}&part=${partNumber}`, "PUT", chunk);

    const part = yield* Schema.decodeUnknownEffect(
      Schema.Struct({
        partNumber: Schema.Literal(partNumber),
        etag: Schema.String.check(Schema.isMinLength(1)),
      }),
    )(value).pipe(Effect.mapError(() => fail("Transport", "Invalid upload part receipt.")));

    return nextUpload({ session, parts: [...state.parts, part] });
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

export function upload(
  slug: string,
  blob: UploadSource,
  type: Asset["type"],
  idempotencyKey: string,
) {
  return Effect.gen(function* () {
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
        case "sending":
          state = yield* sendUploadPart(state, blob);
          break;
        case "completing":
          state = yield* completeClientUpload(state);
          break;
      }
    }

    return state.asset;
  });
}
