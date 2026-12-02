import { Effect, Schema } from "effect";
import { LocalError } from "./errors";

export type DeploymentHealth =
  | { phase: "discovery" | "owner"; attempt: number }
  | { phase: "waiting"; attempt: number; detail: string }
  | { phase: "ready" }
  | { phase: "failed"; message: string };

type HealthEvent =
  | { type: "discovered" | "protected" | "unprotected" | "retry" }
  | { type: "unavailable"; detail: string };

const unavailable = (detail: string) =>
  `Deployment finished, but health checks are not ready: ${detail}. Check DNS propagation and Access protocol routes. Resources and state were retained; inspect the plan before retrying.`;

export function transitionHealth(
  state: DeploymentHealth,
  event: HealthEvent,
  attempts: number,
): DeploymentHealth {
  switch (event.type) {
    case "discovered":
      if (state.phase === "discovery") {
        return { phase: "owner", attempt: state.attempt };
      }

      break;
    case "protected":
      if (state.phase === "owner") {
        return { phase: "ready" };
      }

      break;
    case "unprotected":
      if (state.phase === "owner") {
        return {
          phase: "failed",
          message:
            "Deployment finished, but the owner authentication health check failed. Inspect Access before use; state was retained.",
        };
      }

      break;
    case "unavailable":
      if (state.phase === "discovery" || state.phase === "owner") {
        return state.attempt < attempts
          ? { phase: "waiting", attempt: state.attempt, detail: event.detail }
          : { phase: "failed", message: unavailable(event.detail) };
      }

      break;
    case "retry":
      if (state.phase === "waiting") {
        return { phase: "discovery", attempt: state.attempt + 1 };
      }

      break;
  }

  throw new Error(`Cannot ${event.type} health check in ${state.phase}.`);
}

export const verifyInstallationHealth = Effect.fn(function* (
  origin: string,
  options: {
    fetch?: typeof fetch;
    wait?: (ms: number) => Effect.Effect<void>;
    attempts?: number;
  } = {},
) {
  const request = options.fetch ?? fetch;
  const wait = options.wait ?? Effect.sleep;
  const attempts = options.attempts ?? 12;

  let state: DeploymentHealth =
    attempts > 0
      ? { phase: "discovery", attempt: 1 }
      : { phase: "failed", message: unavailable("MCP discovery is not ready") };

  while (true) {
    switch (state.phase) {
      case "discovery":
        state = transitionHealth(state, yield* discoveryHealth(origin, request), attempts);
        break;
      case "owner":
        state = transitionHealth(state, yield* ownerHealth(origin, request), attempts);
        break;
      case "waiting":
        yield* wait(5000);
        state = transitionHealth(state, { type: "retry" }, attempts);
        break;
      case "ready":
        return;
      case "failed":
        return yield* Effect.fail(
          new LocalError({ operation: "installation.health", message: state.message }),
        );
    }
  }
});

const requestHealth = Effect.fn(function* (
  request: typeof fetch,
  url: string,
  init: RequestInit = {},
) {
  const controller = yield* Effect.acquireRelease(
    Effect.sync(() => new AbortController()),
    (controller) => Effect.sync(() => controller.abort()),
  );

  return yield* Effect.tryPromise({
    try: () => request(url, { ...init, redirect: "manual", signal: controller.signal }),
    catch: (cause) =>
      new LocalError({
        operation: "installation.health",
        message: "Health endpoint is unreachable.",
        cause,
      }),
  });
});

function ownerHealth(origin: string, request: typeof fetch): Effect.Effect<HealthEvent> {
  return requestHealth(request, `${origin}/api/v1/list_grants`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  }).pipe(
    Effect.map((response): HealthEvent => ({
      type: [302, 401, 403].includes(response.status) ? "protected" : "unprotected",
    })),
    Effect.scoped,
    Effect.timeout(10_000),
    Effect.catch(() =>
      Effect.succeed<HealthEvent>({
        type: "unavailable",
        detail: "the owner route is unreachable",
      }),
    ),
  );
}

function discoveryHealth(origin: string, request: typeof fetch): Effect.Effect<HealthEvent> {
  return Effect.gen(function* () {
    const response = yield* requestHealth(
      request,
      `${origin}/.well-known/oauth-protected-resource/mcp`,
    );

    const body = yield* Effect.tryPromise({
      try: () => response.json(),
      catch: (cause) =>
        new LocalError({
          operation: "installation.health",
          message: "Invalid discovery response.",
          cause,
        }),
    });

    if (
      response.ok &&
      Schema.is(Schema.Struct({ resource: Schema.Literal(`${origin}/mcp`) }))(body)
    ) {
      return { type: "discovered" } satisfies HealthEvent;
    }

    return {
      type: "unavailable",
      detail: `MCP discovery returned HTTP ${response.status} without the expected resource`,
    } satisfies HealthEvent;
  }).pipe(
    Effect.scoped,
    Effect.timeout(10_000),
    Effect.catch((error) => {
      const dnsFailure = Schema.is(
        Schema.Struct({
          cause: Schema.Struct({ cause: Schema.Struct({ code: Schema.Literal("ENOTFOUND") }) }),
        }),
      )(error);

      return Effect.succeed<HealthEvent>({
        type: "unavailable",
        detail: dnsFailure ? "the hostname is not resolving yet" : "MCP discovery is unreachable",
      });
    }),
  );
}
