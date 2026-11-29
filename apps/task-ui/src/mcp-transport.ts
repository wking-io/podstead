import { Effect, Layer, Option, Schema } from "effect";
import type { App } from "@modelcontextprotocol/ext-apps";
import { DomainError, ErrorCode, fail, Transport } from "../../../packages/sdk/src/index";

const errorDetails = Schema.Struct({
  code: ErrorCode,
  message: Schema.String,
  retryable: Schema.Boolean,
});

function responseError(value: Schema.Json | undefined, message: string) {
  return Option.match(Schema.decodeUnknownOption(errorDetails)(value), {
    onSome: (details) => new DomainError(details),
    onNone: () => fail("Transport", message),
  });
}

export function mcpTransport(
  app: Pick<App, "callServerTool">,
  fetcher: typeof globalThis.fetch = globalThis.fetch,
) {
  return Layer.succeed(Transport, {
    request: (name, input) =>
      Effect.tryPromise({
        try: async (signal) => {
          const response = await app.callServerTool({ name, arguments: input }, { signal });

          const envelope = Schema.decodeUnknownSync(
            Schema.Struct({
              result: Schema.optionalKey(Schema.Json),
              error: Schema.optionalKey(Schema.Json),
            }),
          )(response.structuredContent ?? {});

          if (response.isError) {
            throw responseError(
              envelope.error,
              response.content
                .flatMap((content) => (content.type === "text" ? [content.text] : []))
                .join(" ") || "The host rejected the request.",
            );
          }

          if (envelope.result === undefined) {
            throw fail("Transport", "Invalid host response.");
          }

          return envelope.result;
        },
        catch: (error) =>
          error instanceof DomainError
            ? error
            : fail("Transport", "Request failed or was interrupted."),
      }),
    binary: (url, method, body) =>
      Effect.tryPromise({
        try: async (signal) => {
          const response = await fetcher(url, {
            method,
            body,
            signal,
            headers: Schema.is(Schema.String)(body)
              ? { "Content-Type": "application/json" }
              : undefined,
            credentials: "omit",
            redirect: "error",
          });

          const value = Schema.decodeUnknownSync(Schema.JsonObject)(await response.json());

          if (!response.ok || value.error) {
            throw responseError(
              value.error,
              `Upload failed (${response.status}). Retry with the original idempotency key.`,
            );
          }

          return value;
        },
        catch: (error) =>
          error instanceof DomainError
            ? error
            : fail("Transport", "Request failed or was interrupted."),
      }),
  });
}
