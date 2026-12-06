import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { spawn } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { Effect, Match, Predicate } from "effect";
import { LocalError } from "./errors";

const loginTimeout = 5 * 60 * 1000;

const page = (message: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Podstead</title></head><body><p>${message}</p></body></html>`;

const reply = (response: ServerResponse, status: number, message: string) => {
  response.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'",
  });
  response.end(page(message));
};

const readForm = (request: IncomingMessage) =>
  new Promise<URLSearchParams>((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;

      if (body.length > 32_768) {
        reject(new Error("Sign-in response is too large."));
        request.destroy();
      }
    });
    request.on("end", () => resolve(new URLSearchParams(body)));
    request.on("error", reject);
  });

const sameState = (expected: string, actual: string | null) =>
  actual !== null &&
  actual.length === expected.length &&
  timingSafeEqual(Buffer.from(actual), Buffer.from(expected));

export function loginUrl(origin: string, port: number, state: string) {
  const url = new URL("/cli/login", origin);
  url.searchParams.set("port", String(port));
  url.searchParams.set("state", state);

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

export const waitForBrowserLogin = (origin: string, open = true) =>
  Effect.callback<string, LocalError>((resume) => {
    const state = randomBytes(32).toString("hex");
    let settled = false;

    const server = createServer((request, response) => {
      if (request.method !== "POST" || request.url !== "/callback") {
        reply(response, 404, "Not found.");

        return;
      }

      readForm(request).then(
        (form) => {
          const token = form.get("token");

          if (!sameState(state, form.get("state")) || !token) {
            reply(
              response,
              400,
              "This sign-in did not come from this terminal. Run podstead login again.",
            );

            return;
          }

          reply(response, 200, "Signed in. You can close this tab and return to your terminal.");
          finish(Effect.succeed(token));
        },
        () => reply(response, 400, "Sign-in failed. Run podstead login again."),
      );
    });

    const timer = setTimeout(
      () =>
        finish(
          Effect.fail(
            new LocalError({
              operation: "login",
              code: "Precondition",
              message: "Sign-in timed out after 5 minutes. Run podstead login again.",
            }),
          ),
        ),
      loginTimeout,
    );

    function finish(result: Effect.Effect<string, LocalError>) {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timer);
      server.close();
      resume(result);
    }

    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = !address || Predicate.isString(address) ? 0 : address.port;
      const url = loginUrl(origin, port, state);
      process.stderr.write(
        `Opening your browser to sign in. If it does not open, visit:\n${url}\n`,
      );

      if (open) {
        openBrowser(url);
      }
    });

    return Effect.sync(() => {
      clearTimeout(timer);
      server.close();
    });
  });
