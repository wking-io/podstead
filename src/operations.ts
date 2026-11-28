import { tokenHash } from "./grants";
import { Effect, Schema } from "effect";
import {
  defaultAgentCapabilities,
  DomainError,
  remoteError,
  operations,
  operationNames,
  fail,
  type Actor,
  type Input,
  type Operation,
} from "@r2cast/contracts";
import { allowed, authorize } from "@r2cast/core";
import { agentAuthorized, identity, localAuth, checkOrigin } from "./auth";
import { body, json, serveObject } from "./http";
import { uploads } from "./uploads";
import { publicKey } from "./model";
import { registry } from "../packages/ui/src/registry";
import { oauthActor } from "./oauth";
import { feedbackPolicy } from "./feedback";
import { inspectMediaHeader } from "./media";

export async function actorFor(request: Request, env: Env): Promise<Actor | null> {
  checkOrigin(request);
  const bearer = request.headers.get("authorization");
  if (bearer) {
    if (!bearer.startsWith("Bearer ") || bearer.length > 2000) return null;
    const actor = await env.DIRECTORY.getByName("directory").actor(bearer.slice(7));
    if (actor) return actor;
    // Explicit compatibility grant for installations created before scoped
    // credentials. It never includes publication or credential administration.
    if (agentAuthorized(request, env)) {
      const shows: string[] = [];
      let after = "";
      do {
        const page = await env.DIRECTORY.getByName("directory").list(after);
        shows.push(...page.items.map((s) => s.slug));
        after = page.next ?? "";
      } while (after);
      return {
        id: "legacy-agent",
        kind: "agent",
        source: "legacy",
        grants: [
          {
            id: "legacy-installation-drafts",
            principal: "legacy-agent",
            shows,
            capabilities: defaultAgentCapabilities,
            expiresAt: null,
            revokedAt: null,
          },
        ],
      };
    }
    return oauthActor(request, env, bearer.slice(7));
  }
  const user = await identity(request, env);
  if (!user) return null;
  return { id: user.email, kind: "owner", source: "api", grants: [] };
}
export const errorStatus = {
  Validation: 400,
  Forbidden: 403,
  NotFound: 404,
  Conflict: 409,
  Precondition: 412,
  Storage: 503,
  Transport: 502,
} as const;
export async function execute(
  operation: Operation,
  raw: unknown,
  actor: Actor,
  env: Env,
  origin: string,
): Promise<unknown> {
  const definition = operations[operation];
  let data: Input<Operation>;
  try {
    data = Schema.decodeUnknownSync(definition.input, { onExcessProperty: "error" })(raw);
  } catch (e) {
    throw fail("Validation", e instanceof Error ? e.message : "Invalid input.");
  }
  const slug = "slug" in data ? data.slug : undefined;
  authorize(actor, definition.capability, slug, Date.now());
  const directory = env.DIRECTORY.getByName("directory");
  if (operation === "feedback_policy") return feedbackPolicy(env);
  if (operation === "prepare_ui_feedback")
    return directory.prepareFeedback(data as Input<"prepare_ui_feedback">, actor);
  if (operation === "list_ui_feedback" || operation === "delete_ui_feedback")
    return directory.reviewFeedback(operation, data as Input<typeof operation>, actor);
  if (operation === "list_views") {
    const query = (data as Input<"list_views">).query.toLowerCase();
    return {
      ...registry,
      views: registry.views.filter((v) => `${v.id} ${v.purpose}`.toLowerCase().includes(query)),
      components: registry.components.filter((c) =>
        `${c.id} ${c.purpose}`.toLowerCase().includes(query),
      ),
    };
  }
  if (operation === "open_view") {
    const d = data as Input<"open_view">;
    const params = new URLSearchParams(
      Object.entries(d).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    );
    return {
      view: d.view,
      url: `${origin}/task/index.html?${params}`,
      resourceUri: registry.resourceUri,
      context: d,
      feedback: await directory.feedbackContext(d, actor),
    };
  }
  if (operation === "capabilities")
    return {
      version: "0.2.0",
      actor: { id: actor.id, kind: actor.kind },
      operations: operationNames.map((name) => ({
        name,
        description: operations[name].description,
        available: allowed(actor, operations[name].capability, slug, Date.now()),
        capability: operations[name].capability,
        mutates: operations[name].mutates,
      })),
      features: {
        revisions: true,
        releases: true,
        markers: true,
        chapters: true,
        audioEditing: false,
        taskUI: true,
      },
      scheduleRevocationPolicy:
        "Accepted schedules survive credential revocation; cancel explicitly.",
    };
  if (operation === "list_grants") return directory.listGrants();
  if (operation === "create_grant")
    return directory.createGrant(data as Input<"create_grant">, actor.id);
  if (operation === "revoke_grant")
    return directory.revokeGrant(data as Input<"revoke_grant">, actor.id);
  if (operation === "list_podcasts") {
    const d = data as Input<"list_podcasts">;
    if (actor.kind === "owner") return directory.list(d.after);
    const items: { slug: string; createdAt: string }[] = [];
    let cursor = d.after;
    do {
      const page = await directory.list(cursor);
      items.push(...page.items.filter((s) => allowed(actor, "podcasts:read", s.slug, Date.now())));
      cursor = page.next ?? "";
    } while (cursor && items.length < 51);
    // A cursor must not disclose the address of an inaccessible podcast.
    return { items: items.slice(0, 50), next: items.length > 50 ? items[49]!.slug : null };
  }
  if (operation === "create_podcast") {
    const d = data as Input<"create_podcast">;
    const claim = await directory.claimCreate(d, actor);
    if (claim.error) throw fail("Conflict", claim.error);
    if (claim.result) return JSON.parse(claim.result);
    const podcast = env.PODCASTS.getByName(d.slug);
    await podcast.initialize(d.slug, d.title, false);
    const created = unwrap(
      await podcast.command(
        "get_podcast",
        { slug: d.slug, after: "" },
        { ...actor, kind: "owner" },
      ),
    );
    return JSON.parse(await directory.completeCreate(d, actor, JSON.stringify(created)));
  }
  if (!slug || !(await directory.exists(slug))) throw fail("NotFound", "Podcast not found.");
  const podcast = env.PODCASTS.getByName(slug);
  if (operation === "prepare_upload" || operation === "get_upload") {
    const transfer =
      operation === "prepare_upload"
        ? await podcast.prepareTransfer(data as Input<"prepare_upload">, actor)
        : await podcast.transfer(
            (data as Input<"get_upload">).key,
            (data as Input<"get_upload">).uploadId,
            actor,
          );
    const {
      receipt: _receipt,
      fingerprint: _fingerprint,
      principal: _principal,
      actorKind: _actorKind,
      legacyEpoch: _legacyEpoch,
      accessToken,
      expiresAt: _expiresAt,
      ...safe
    } = transfer;
    const root = `${origin}/api/transfers/${slug}`;
    const query = new URLSearchParams({
      key: transfer.key,
      uploadId: transfer.uploadId,
      token: accessToken,
    });
    return {
      ...safe,
      partUrl: `${root}/part?${query}`,
      completeUrl: `${root}/complete?${query}`,
      abortUrl: `${root}?${query}`,
    };
  }
  if (operation === "preview_asset") {
    const d = data as Input<"preview_asset">;
    const preview = await podcast.preview(d.key, actor);
    return {
      url: `${origin}/api/preview/${slug}?token=${encodeURIComponent(preview.token)}`,
      expiresAt: new Date(preview.expiresAt).toISOString(),
    };
  }
  const result = unwrap(await env.PODCASTS.getByName(slug).command(operation, data, actor));
  return operation === "get_distribution"
    ? { ...(result as object), studioUrl: `${origin}/?show=${slug}&view=distribution` }
    : result;
}

export async function transferRoute(request: Request, env: Env) {
  const url = new URL(request.url);
  const match = /^\/api\/transfers\/([a-z0-9-]+)(?:\/(part|complete))?$/.exec(url.pathname);
  if (!match) return json({ error: "Not found." }, 404);
  if (request.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "PUT, POST, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "300",
      },
    });
  const stub = env.PODCASTS.getByName(match[1]);
  const key = url.searchParams.get("key") ?? "";
  const uploadId = url.searchParams.get("uploadId") ?? "";
  let actor: Actor | null;
  if (url.searchParams.has("token")) {
    const access = await stub.transferAccess(key, uploadId, url.searchParams.get("token")!);
    if (!access) return json({ error: "Upload authorization expired." }, 401);
    actor = await env.DIRECTORY.getByName("directory").principal(access.principal);
    if (
      !actor &&
      access.principal === "legacy-agent" &&
      env.MCP_TOKEN &&
      access.legacyEpoch === tokenHash(env.MCP_TOKEN)
    )
      actor = {
        id: "legacy-agent",
        kind: "agent",
        source: "legacy",
        grants: [
          {
            id: "legacy",
            principal: "legacy-agent",
            shows: [match[1]],
            capabilities: ["assets:upload"],
            expiresAt: null,
            revokedAt: null,
          },
        ],
      };
    if (!actor) {
      // Owner-minted transfer tokens carry only this upload's authority. They
      // cannot authorize metadata changes, grants, preview or publication.
      if (access.actorKind !== "owner") return json({ error: "Upload permission revoked." }, 403);
      actor = { id: access.principal, kind: "owner", source: "upload-token", grants: [] };
    }
  } else actor = await actorFor(request, env);
  if (!actor) return json({ error: "Authentication required." }, 401);
  authorize(actor, "assets:upload", match[1], Date.now());
  if (
    !url.searchParams.has("token") &&
    actor.kind === "owner" &&
    localAuth(request, env) &&
    request.headers.get("origin") !== url.origin
  )
    throw fail("Forbidden", "Local owner uploads require a matching Origin header.");
  const transfer = await stub.transfer(key, uploadId, actor);
  if (transfer.state === "aborted") throw fail("Conflict", "Upload was aborted.");
  if (transfer.state === "completed" && match[2] === "complete") {
    const response = json({ key, bytes: transfer.bytes, type: transfer.type });
    response.headers.set("Access-Control-Allow-Origin", "*");
    return response;
  }
  if (transfer.state !== "uploading") throw fail("Conflict", "Upload already completed.");
  const response = await uploads(request, env, match[1], match[2] ?? "", url);
  if (response.ok) {
    if (match[2] === "part")
      await stub.recordTransfer(key, uploadId, actor, {
        part: (await response.clone().json()) as R2UploadedPart,
      });
    if (match[2] === "complete") {
      const object = await env.PRIVATE.get(key, { range: { offset: 0, length: 65536 } });
      if (!object) throw fail("Precondition", "Completed asset missing.");
      const bytes = new Uint8Array(await object.arrayBuffer());
      try {
        inspectMediaHeader(bytes, transfer.type);
      } catch (error) {
        await env.PRIVATE.delete(key);
        await stub.recordTransfer(key, uploadId, actor, { state: "aborted" });
        throw error;
      }
      await stub.recordTransfer(key, uploadId, actor, { state: "completed" });
    }
    if (request.method === "DELETE")
      await stub.recordTransfer(key, uploadId, actor, { state: "aborted" });
  }
  response.headers.set("Access-Control-Allow-Origin", "*");
  return response;
}
export async function previewRoute(request: Request, env: Env) {
  const url = new URL(request.url);
  const slug = url.pathname.slice("/api/preview/".length);
  if (!["GET", "HEAD"].includes(request.method) || !/^[a-z0-9-]+$/.test(slug))
    return json({ error: "Not found." }, 404);
  const entry = await env.PODCASTS.getByName(slug).previewAccess(
    url.searchParams.get("token") ?? "",
  );
  if (!entry) return json({ error: "Preview expired or unavailable." }, 401);
  if (entry.principal.startsWith("legacy:")) {
    if (!env.MCP_TOKEN || entry.principal !== `legacy:${tokenHash(env.MCP_TOKEN)}`)
      return json({ error: "Preview permission revoked." }, 403);
  } else if (entry.principal !== "owner") {
    const actor =
      entry.principal === "legacy-agent"
        ? null
        : await env.DIRECTORY.getByName("directory").principal(entry.principal);
    if (!actor || !allowed(actor, "assets:preview", slug, Date.now()))
      return json({ error: "Preview permission revoked." }, 403);
  }
  const privateCopy = await env.PRIVATE.head(entry.key);
  return serveObject(
    request,
    privateCopy ? env.PRIVATE : env.PUBLIC,
    privateCopy ? entry.key : publicKey(entry.key),
    true,
  );
}
function unwrap(
  result: Awaited<ReturnType<DurableObjectStub<import("./podcast").Podcast>["command"]>>,
): unknown {
  if (!result.ok) throw new DomainError(result.error);
  return result.value;
}
export async function operationRoute(request: Request, env: Env, operation: string) {
  try {
    const actor = await actorFor(request, env);
    if (!actor)
      return json(
        {
          error: {
            code: "Forbidden",
            message: "Authenticate as an owner or scoped agent.",
            retryable: false,
          },
        },
        401,
      );
    if (!operationNames.includes(operation as Operation))
      throw fail("NotFound", "Operation not found.");
    if (request.method !== "POST")
      return json(
        { error: { code: "Validation", message: "Use POST with a JSON input.", retryable: false } },
        405,
      );
    if (
      actor.kind === "owner" &&
      localAuth(request, env) &&
      request.headers.get("origin") !== new URL(request.url).origin
    )
      throw fail("Forbidden", "Local owner commands require a matching Origin header.");
    return json({
      value: await execute(
        operation as Operation,
        await body(request),
        actor,
        env,
        new URL(request.url).origin,
      ),
    });
  } catch (caught) {
    const e = remoteError(caught) ?? caught;
    if (e instanceof DomainError)
      return json(
        { error: { code: e.code, message: e.message, retryable: e.retryable } },
        errorStatus[e.code],
      );
    if (Schema.isSchemaError(e))
      return json({ error: { code: "Validation", message: e.message, retryable: false } }, 400);
    return json(
      {
        error: {
          code: "Storage",
          message: "Operation failed. Retry with the same idempotency key.",
          retryable: true,
        },
      },
      503,
    );
  }
}
