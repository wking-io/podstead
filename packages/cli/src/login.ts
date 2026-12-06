import { createServer } from "node:http";
import type { ServerResponse } from "node:http";
import { createInterface } from "node:readline";
import { spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, rm, stat } from "node:fs/promises";
import { Effect, Match, Option, Predicate, Schema } from "effect";
import { LocalError } from "./errors";

const loginTimeout = 5 * 60 * 1000;

const refreshMargin = 60_000;

const lockStale = 30_000;

export const sessionScope = "podstead podstead:session offline_access";

export const OAuthSession = Schema.Struct({
  clientId: Schema.String,
  access: Schema.String,
  refresh: Schema.String,
  expires: Schema.Number,
});

export type OAuthSession = typeof OAuthSession.Type;

const TokenResponse = Schema.Struct({
  access_token: Schema.String,
  refresh_token: Schema.optionalKey(Schema.String),
  expires_in: Schema.Number,
});

const RegistrationResponse = Schema.Struct({ client_id: Schema.String });

const loginError = (message: string, cause?: unknown) =>
  new LocalError({ operation: "login", code: "Precondition", message, cause });

const signInAgain = "Your Podstead sign-in has ended. Run podstead login to sign in again.";

const page = (message: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Podstead</title></head><body><p>${message}</p></body></html>`;

const reply = (response: ServerResponse, status: number, message: string) => {
  response.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'",
    "Referrer-Policy": "no-referrer",
  });
  response.end(page(message));
};

const pasteHint =
  'After you approve, the browser returns to http://127.0.0.1 on this computer.\nIf it shows "can\'t connect" or "site can\'t be reached" (for example on a phone or another computer),\ncopy the full address from its address bar, paste it here and press Enter. Still listening...\n';

const pasteRetry =
  "That address does not finish this sign-in. Paste the full address from the browser's address bar, starting with http://127.0.0.1.\n";

const sameState = (expected: string, actual: string | null) =>
  actual !== null &&
  actual.length === expected.length &&
  timingSafeEqual(Buffer.from(actual), Buffer.from(expected));

const postJson = <A>(
  url: string,
  body: URLSearchParams | string,
  schema: Schema.Codec<A, unknown>,
) =>
  Effect.tryPromise({
    try: async () => {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": Predicate.isString(body)
            ? "application/json"
            : "application/x-www-form-urlencoded",
        },
        body: body.toString(),
        redirect: "error",
      });

      return { status: response.status, data: await response.json().catch(() => null) };
    },
    catch: (cause) => loginError(`Cannot reach ${new URL(url).origin}.`, cause),
  }).pipe(
    Effect.flatMap(({ status, data }) =>
      status >= 200 && status < 300
        ? Schema.decodeUnknownEffect(schema)(data).pipe(
            Effect.mapError((cause) =>
              loginError("The studio sent an unexpected response.", cause),
            ),
          )
        : Effect.fail(loginError(`The studio refused the sign-in (HTTP ${status}).`, data)),
    ),
  );

export const registerClient = (origin: string) =>
  postJson(
    `${origin}/oauth/register`,
    JSON.stringify({
      client_name: "Podstead CLI",
      redirect_uris: ["http://127.0.0.1/callback"],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
    RegistrationResponse,
  ).pipe(Effect.map((registration) => registration.client_id));

const toSession = (
  clientId: string,
  token: typeof TokenResponse.Type,
  previous?: OAuthSession,
): Effect.Effect<OAuthSession, LocalError> => {
  const refresh = token.refresh_token ?? previous?.refresh;

  return refresh
    ? Effect.succeed({
        clientId,
        access: token.access_token,
        refresh,
        expires: Date.now() + token.expires_in * 1000,
      })
    : Effect.fail(loginError("The studio did not return a refresh token."));
};

export function authorizeUrl(
  origin: string,
  input: { clientId: string; redirectUri: string; state: string; challenge: string },
) {
  const url = new URL("/authorize", origin);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    scope: sessionScope,
    state: input.state,
    code_challenge: input.challenge,
    code_challenge_method: "S256",
    resource: `${origin}/mcp`,
  }).toString();

  return url.href;
}

function openBrowser(url: string) {
  const [command, args] = Match.value(process.platform).pipe(
    Match.when("darwin", () => ["open", [url]] as const),
    Match.when("win32", () => ["cmd", ["/c", "start", "", url]] as const),
    Match.orElse(() => ["xdg-open", [url]] as const),
  );

  try {
    const child = spawn(command, args, { stdio: "ignore", detached: true });
    child.on("error", () => undefined);
    child.unref();
  } catch {
    return;
  }
}

type Callback = { code: string; redirectUri: string };

const readCallback = (value: string, state: string): Option.Option<string> => {
  const url = URL.parse(value.trim());
  const code = url?.searchParams.get("code");

  return url && code && sameState(state, url.searchParams.get("state"))
    ? Option.some(code)
    : Option.none();
};

const waitForCode = (origin: string, clientId: string, challenge: string, open: boolean) =>
  Effect.callback<Callback, LocalError>((resume) => {
    const state = randomBytes(32).toString("hex");
    let settled = false;
    let redirectUri = "";

    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");

      if (request.method !== "GET" || url.pathname !== "/callback") {
        reply(response, 404, "Not found.");

        return;
      }

      const code = readCallback(url.href, state);

      if (Option.isNone(code)) {
        reply(response, 400, "This sign-in did not finish. Run podstead login again.");
        finish(
          Effect.fail(loginError("Sign-in was cancelled or did not come from this terminal.")),
        );

        return;
      }

      reply(response, 200, "Signed in. You can close this tab and return to your terminal.");
      finish(Effect.succeed({ code: code.value, redirectUri }));
    });

    const prompt = createInterface({ input: process.stdin, terminal: false });

    prompt.on("line", (line) => {
      const code = readCallback(line, state);

      if (Option.isSome(code)) {
        finish(Effect.succeed({ code: code.value, redirectUri }));

        return;
      }

      if (line.trim()) {
        process.stderr.write(pasteRetry);
      }
    });

    const timer = setTimeout(
      () =>
        finish(
          Effect.fail(loginError("Sign-in timed out after 5 minutes. Run podstead login again.")),
        ),
      loginTimeout,
    );

    function finish(result: Effect.Effect<Callback, LocalError>) {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timer);
      prompt.close();
      process.stdin.destroy();
      server.close();
      resume(result);
    }

    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = !address || Predicate.isString(address) ? 0 : address.port;
      redirectUri = `http://127.0.0.1:${port}/callback`;
      const url = authorizeUrl(origin, { clientId, redirectUri, state, challenge });

      process.stderr.write(
        `${open ? "Opening your browser to sign in. If it does not open, visit" : "Sign in by visiting"}:\n${url}\n\n${pasteHint}`,
      );

      if (open) {
        openBrowser(url);
      }
    });

    return Effect.sync(() => finish(Effect.fail(loginError("Sign-in was interrupted."))));
  });

export const browserLogin = Effect.fn(function* (origin: string, open: boolean) {
  const clientId = yield* registerClient(origin);
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const callback = yield* waitForCode(origin, clientId, challenge, open);

  const token = yield* postJson(
    `${origin}/oauth/token`,
    new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code: callback.code,
      redirect_uri: callback.redirectUri,
      code_verifier: verifier,
      resource: `${origin}/mcp`,
    }),
    TokenResponse,
  );

  return yield* toSession(clientId, token);
});

export const refreshSession = (origin: string, session: OAuthSession) =>
  postJson(
    `${origin}/oauth/token`,
    new URLSearchParams({
      grant_type: "refresh_token",
      client_id: session.clientId,
      refresh_token: session.refresh,
      resource: `${origin}/mcp`,
    }),
    TokenResponse,
  ).pipe(
    Effect.flatMap((token) => toSession(session.clientId, token, session)),
    Effect.mapError((cause) => loginError(signInAgain, cause)),
  );

export const revokeSession = (origin: string, session: OAuthSession) =>
  Effect.tryPromise({
    try: () =>
      fetch(`${origin}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          token: session.refresh,
          token_type_hint: "refresh_token",
          client_id: session.clientId,
        }).toString(),
        redirect: "error",
      }),
    catch: (cause) => loginError(`Cannot reach ${origin} to end the session.`, cause),
  }).pipe(Effect.map((response) => response.ok));

const acquireLock = async (path: string) => {
  const deadline = Date.now() + 10_000;

  while (Date.now() < deadline) {
    const acquired = await mkdir(path, { mode: 0o700 }).then(
      () => true,
      () => false,
    );

    if (acquired) {
      return;
    }

    const age = await stat(path).then(
      (info) => Date.now() - info.mtimeMs,
      () => 0,
    );

    if (age > lockStale) {
      await rm(path, { recursive: true, force: true });
    }

    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
  }

  throw loginError("Another Podstead command is refreshing the sign-in. Try again.");
};

type SessionStore = {
  lock: string;
  load: () => Promise<OAuthSession | undefined>;
  save: (session: OAuthSession) => Promise<void>;
};

export function sessionHeaders(origin: string, initial: OAuthSession, store: SessionStore) {
  let session = initial;

  return async () => {
    if (session.expires > Date.now() + refreshMargin) {
      return { Authorization: `Bearer ${session.access}` };
    }

    await acquireLock(store.lock);

    try {
      const stored = await store.load();

      if (stored && stored.expires > Date.now() + refreshMargin) {
        session = stored;
      } else {
        session = await Effect.runPromise(refreshSession(origin, stored ?? session));
        await store.save(session);
      }
    } finally {
      await rm(store.lock, { recursive: true, force: true });
    }

    return { Authorization: `Bearer ${session.access}` };
  };
}
