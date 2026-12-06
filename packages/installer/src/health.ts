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

export const publicResolver = "https://1.1.1.1/dns-query";

export type PublicDns = "resolved" | "missing" | "unknown";

export function resolvePublicly(
  host: string,
  request: typeof fetch = fetch,
): Effect.Effect<PublicDns> {
  const lookup = (type: "A" | "AAAA") =>
    Effect.tryPromise(async () => {
      const response = await request(
        `${publicResolver}?name=${encodeURIComponent(host)}&type=${type}`,
        { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5000) },
      );

      if (!response.ok) {
        throw new Error(`DNS over HTTPS returned ${response.status}`);
      }

      return Schema.decodeUnknownSync(
        Schema.Struct({
          Status: Schema.Number,
          Answer: Schema.optional(Schema.Array(Schema.Struct({ type: Schema.Number }))),
        }),
      )(await response.json());
    });

  return Effect.all([lookup("A"), lookup("AAAA")], { concurrency: 2 }).pipe(
    Effect.map((answers): PublicDns =>
      answers.some((answer) => answer.Status === 0 && (answer.Answer?.length ?? 0) > 0)
        ? "resolved"
        : "missing",
    ),
    Effect.catch(() => Effect.succeed<PublicDns>("unknown")),
  );
}

const waitForPublicDns = Effect.fn(function* (
  host: string,
  resolve: (host: string) => Effect.Effect<PublicDns>,
  wait: (ms: number) => Effect.Effect<void>,
  attempts: number,
) {
  for (let attempt = 1; ; attempt++) {
    const answer = yield* resolve(host);

    if (answer !== "missing") {
      return answer;
    }

    if (attempt >= attempts) {
      return yield* Effect.fail(
        new LocalError({
          operation: "installation.health",
          message: unavailable(
            `${host} does not resolve on public DNS (1.1.1.1) yet. Do not open or share the MCP link until it does`,
          ),
        }),
      );
    }

    yield* wait(5000);
  }
});

export const verifyInstallationHealth = Effect.fn(function* (
  origin: string,
  options: {
    fetch?: typeof fetch;
    wait?: (ms: number) => Effect.Effect<void>;
    attempts?: number;
    resolve?: (host: string) => Effect.Effect<PublicDns>;
    dnsAttempts?: number;
  } = {},
) {
  const request = options.fetch ?? fetch;
  const wait = options.wait ?? Effect.sleep;
  const attempts = options.attempts ?? 12;

  const publicDns = yield* waitForPublicDns(
    new URL(origin).hostname,
    options.resolve ?? ((host) => resolvePublicly(host)),
    wait,
    options.dnsAttempts ?? 60,
  );

  let state: DeploymentHealth =
    attempts > 0
      ? { phase: "discovery", attempt: 1 }
      : { phase: "failed", message: unavailable("MCP discovery is not ready") };

  while (true) {
    switch (state.phase) {
      case "discovery":
        state = transitionHealth(
          state,
          yield* discoveryHealth(origin, request, publicDns),
          attempts,
        );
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

function discoveryHealth(
  origin: string,
  request: typeof fetch,
  publicDns: PublicDns,
): Effect.Effect<HealthEvent> {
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
        detail: !dnsFailure
          ? "MCP discovery is unreachable"
          : publicDns === "resolved"
            ? "public DNS resolves the hostname, but this computer's resolver does not yet. It may have cached an earlier miss: wait, or flush the DNS cache (macOS: sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder)"
            : "the hostname is not resolving yet",
      });
    }),
  );
}

export type MediaHealth = "ready" | "activating";

const mediaServed = (status: number) => [200, 204, 404].includes(status);

export const verifyMediaHealth = Effect.fn(function* (
  origin: string,
  options: {
    fetch?: typeof fetch;
    wait?: (ms: number) => Effect.Effect<void>;
    attempts?: number;
    resolve?: (host: string) => Effect.Effect<PublicDns>;
  } = {},
) {
  const request = options.fetch ?? fetch;
  const wait = options.wait ?? Effect.sleep;
  const attempts = options.attempts ?? 60;
  const resolve = options.resolve ?? ((host: string) => resolvePublicly(host));
  const host = new URL(origin).hostname;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const served =
      (yield* resolve(host)) !== "missing" &&
      (yield* requestHealth(request, `${origin}/`, { method: "HEAD" }).pipe(
        Effect.map((response) => mediaServed(response.status)),
        Effect.scoped,
        Effect.timeout(10_000),
        Effect.catch(() => Effect.succeed(false)),
      ));

    if (served) {
      return "ready" satisfies MediaHealth;
    }

    if (attempt < attempts) {
      yield* wait(5000);
    }
  }

  return "activating" satisfies MediaHealth;
});
