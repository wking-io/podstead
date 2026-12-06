import { Effect } from "effect";
import { identity, localAuth } from "./auth";
import { escape } from "./render";
import { rpc } from "./rpc";

const text = (body: string, status: number) =>
  new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });

function handoff(port: number, state: string, token: string) {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const action = `http://127.0.0.1:${port}/callback`;

  const body = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Signing in to Podstead</title></head>
<body>
<form method="post" action="${escape(action)}">
<input type="hidden" name="state" value="${escape(state)}">
<input type="hidden" name="token" value="${escape(token)}">
<p>Finishing sign-in for your terminal…</p>
<button type="submit">Continue</button>
</form>
<script nonce="${nonce}">document.forms[0].submit();</script>
</body>
</html>`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; form-action ${action}; base-uri 'none'; frame-ancestors 'none'`,
    },
  });
}

export const cliLogin = Effect.fn(function* (request: Request, env: Env) {
  if (request.method !== "GET") {
    return text("Method not allowed.", 405);
  }

  if (localAuth(request, env)) {
    return text("A local server needs no sign-in. Run podstead connect with its URL.", 400);
  }

  const url = new URL(request.url);
  const port = Number(url.searchParams.get("port"));
  const state = url.searchParams.get("state") ?? "";

  if (!Number.isInteger(port) || port < 1024 || port > 65_535 || !/^[a-f0-9]{64}$/.test(state)) {
    return text("This sign-in link is incomplete. Run podstead login again.", 400);
  }

  const token = request.headers.get("cf-access-jwt-assertion");
  const user = token ? yield* identity(request, env) : null;

  if (!token || !user) {
    return text("Sign in through Cloudflare Access first, then run podstead login again.", 401);
  }

  const actor = yield* rpc(() => env.DIRECTORY.getByName("directory").session(user.email));

  if (!actor) {
    return text("This account has no access to this installation.", 403);
  }

  return handoff(port, state, token);
});
