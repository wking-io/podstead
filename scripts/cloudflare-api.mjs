import { Effect, Schema } from "effect";
import { readJsonResponse } from "./http.mjs";

export class CloudflareError extends Schema.TaggedError()("CloudflareError", {
  status: Schema.Number,
  codes: Schema.Array(Schema.Number),
  path: Schema.String,
}) {
  get message() {
    return `Cloudflare ${this.path} failed (HTTP ${this.status}${this.codes.length ? `; codes ${this.codes.join(", ")}` : ""}). Check the token permissions and account prerequisites in docs/install.md.`;
  }
}

const ResponseData = Schema.Struct({
  success: Schema.Boolean,
  result: Schema.optionalKey(Schema.Json),
  errors: Schema.optionalKey(Schema.Array(Schema.Struct({ code: Schema.Number }))),
  result_info: Schema.optionalKey(
    Schema.Struct({
      total_pages: Schema.optionalKey(
        Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)),
      ),
    }),
  ),
});

export function cloudflareApi(token, fetcher = fetch) {
  if (!Schema.is(Schema.String.check(Schema.isMinLength(20), Schema.isPattern(/^\S+$/)))(token)) {
    throw new Error(
      "Supply a Cloudflare API token through CLOUDFLARE_API_TOKEN or --token-file. See docs/install.md.",
    );
  }

  const request = Effect.fn(
    function* (path, method = "GET", body) {
      if (!path.startsWith("/") || path.startsWith("//") || path.includes("..")) {
        return yield* Effect.fail(new Error("Invalid Cloudflare API path."));
      }

      const controller = yield* Effect.acquireRelease(
        Effect.sync(() => new AbortController()),
        (controller) => Effect.sync(() => controller.abort()),
      );

      const response = yield* Effect.tryPromise(() =>
        fetcher(`https://api.cloudflare.com/client/v4${path}`, {
          method,
          redirect: "error",
          signal: controller.signal,
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      );

      const data = yield* Schema.decodeUnknownEffect(ResponseData)(
        yield* readJsonResponse(response, 8 * 1024 ** 2),
      );

      if (!response.ok || data.success !== true) {
        return yield* new CloudflareError({
          status: response.status,
          codes: (data.errors ?? []).map((error) => error.code).filter(Number.isInteger),
          path: path.split("?")[0],
        });
      }

      return data;
    },
    Effect.scoped,
    Effect.timeout(30_000),
    (task, path, method = "GET") =>
      task.pipe(
        Effect.mapError((error) =>
          error instanceof CloudflareError
            ? error
            : new Error(
                `Cloudflare ${method} ${path.split("?")[0]} could not be completed. Rerun setup to reconcile saved progress; no write is retried automatically.`,
              ),
        ),
      ),
  );

  return {
    get: (path) => request(path).pipe(Effect.map((data) => data.result)),
    post: (path, body) => request(path, "POST", body).pipe(Effect.map((data) => data.result)),
    list: Effect.fn(function* (path) {
      const items = [];

      for (let page = 1; page <= 1000; page++) {
        const data = yield* request(
          `${path}${path.includes("?") ? "&" : "?"}page=${page}&per_page=50`,
        );

        if (!Array.isArray(data.result)) {
          return yield* Effect.fail(new Error(`Expected a list from ${path}.`));
        }

        items.push(...data.result);

        if (data.result.length < 50 || page >= (data.result_info?.total_pages ?? Infinity)) {
          return items;
        }
      }

      return yield* Effect.fail(
        new Error("Too many Cloudflare results; narrow the account scope."),
      );
    }),
  };
}
