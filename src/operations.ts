import type { Podcast, Transfer } from "./podcast";
import { tokenHash } from "./grants";
import { Match, Schema } from "effect";
import {
  defaultAgentCapabilities,
  DomainError,
  remoteError,
  operations,
  decodeCommand,
  outputs,
  operationNames,
  fail,
  Operation,
} from "@r2cast/contracts";
import type { Output, Actor } from "@r2cast/contracts";
import { allowed, authorize } from "@r2cast/core";
import { agentAuthorized, identity, localAuth, checkOrigin } from "./auth";
import { body, json, serveObject, RequestBodyError } from "./http";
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
    if (!bearer.startsWith("Bearer ") || bearer.length > 2000) {
      return null;
    }

    const actor = await env.DIRECTORY.getByName("directory").actor(bearer.slice(7));

    if (actor) {
      return actor;
    }

    // Explicit compatibility grant for installations created before scoped
    // credentials. It never includes publication or credential administration.
    if (agentAuthorized(request, env)) {
      const shows: Array<string> = [];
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

  if (!user) {
    return null;
  }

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

async function listPodcasts(
  directory: ReturnType<Env["DIRECTORY"]["getByName"]>,
  after: string,
  actor: Actor,
) {
  if (actor.kind === "owner") {
    return directory.list(after);
  }

  const items: Array<{ slug: string; createdAt: string }> = [];
  let cursor = after;

  do {
    const page = await directory.list(cursor);
    items.push(
      ...page.items.filter((show) => allowed(actor, "podcasts:read", show.slug, Date.now())),
    );
    cursor = page.next ?? "";
  } while (cursor && items.length < 51);

  // Cursors must not disclose an inaccessible podcast.
  return { items: items.slice(0, 50), next: items.length > 50 ? items[49].slug : null };
}

export async function execute(
  operation: Operation,
  raw: Schema.Json,
  actor: Actor,
  env: Env,
  origin: string,
): Promise<Output<Operation>> {
  const definition = operations[operation];
  let command;

  try {
    command = decodeCommand(operation, raw);
  } catch (error) {
    throw fail("Validation", error instanceof Error ? error.message : "Invalid input.");
  }

  const data = command.input;
  const slug = "slug" in data ? data.slug : undefined;
  authorize(actor, definition.capability, slug, Date.now());
  const directory = env.DIRECTORY.getByName("directory");

  switch (command.operation) {
    case "feedback_policy": {
      return feedbackPolicy(env);
    }

    case "prepare_ui_feedback": {
      return directory.prepareFeedback(command.input, actor);
    }

    case "list_ui_feedback":
    case "delete_ui_feedback": {
      return directory.reviewFeedback(command.operation, command.input, actor);
    }

    case "list_views": {
      const query = command.input.query.toLowerCase();

      return Schema.decodeUnknownSync(outputs.list_views)({
        ...registry,
        views: registry.views.filter((v) => `${v.id} ${v.purpose}`.toLowerCase().includes(query)),
        components: registry.components.filter((c) =>
          `${c.id} ${c.purpose}`.toLowerCase().includes(query),
        ),
      });
    }

    case "open_view": {
      const d = command.input;

      const params = new URLSearchParams(
        Object.entries(d).filter((entry): entry is [string, string] => entry[1] !== undefined),
      );

      return {
        view: d.view,
        url: `${origin}/task/index.html?${params.toString()}`,
        resourceUri: registry.resourceUri,
        context: d,
        feedback: await directory.feedbackContext(d, actor),
      };
    }

    case "capabilities": {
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
    }

    case "list_grants": {
      return directory.listGrants();
    }

    case "create_grant": {
      return directory.createGrant(command.input, actor.id);
    }

    case "revoke_grant": {
      return directory.revokeGrant(command.input, actor.id);
    }

    case "list_podcasts":
      return listPodcasts(directory, command.input.after, actor);

    case "create_podcast": {
      const d = command.input;
      const claim = await directory.claimCreate(d, actor);

      if (claim.kind === "conflict") {
        throw fail("Conflict", claim.message);
      }

      if (claim.kind === "ready") {
        return Schema.decodeUnknownSync(outputs.create_podcast)(JSON.parse(claim.result));
      }

      const podcast = env.PODCASTS.getByName(d.slug);
      await podcast.initialize(d.slug, d.title, false);

      const created = unwrap(
        await podcast.command(
          "get_podcast",
          { slug: d.slug, after: "" },
          { ...actor, kind: "owner" },
        ),
      );

      return Schema.decodeUnknownSync(outputs.create_podcast)(
        JSON.parse(await directory.completeCreate(d, actor, JSON.stringify(created))),
      );
    }

    default:
      break;
  }

  if (!slug || !(await directory.exists(slug))) {
    throw fail("NotFound", "Podcast not found.");
  }

  const podcast = env.PODCASTS.getByName(slug);

  switch (command.operation) {
    case "prepare_upload":
    case "get_upload": {
      const transfer =
        command.operation === "prepare_upload"
          ? await podcast.prepareTransfer(command.input, actor)
          : await podcast.transfer(command.input.key, command.input.uploadId, actor);

      const {
        receipt: _receipt,
        fingerprint: _fingerprint,
        principal: _principal,
        actorKind: _actorKind,
        legacyEpoch: _legacyEpoch,
        accessToken,
        activity: _activity,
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
        partUrl: `${root}/part?${query.toString()}`,
        completeUrl: `${root}/complete?${query.toString()}`,
        abortUrl: `${root}?${query.toString()}`,
      };
    }

    case "preview_asset": {
      const d = command.input;
      const preview = await podcast.preview(d.key, actor);

      return {
        url: `${origin}/api/preview/${slug}?token=${encodeURIComponent(preview.token)}`,
        expiresAt: new Date(preview.expiresAt).toISOString(),
      };
    }

    default:
      break;
  }

  const result = unwrap(await env.PODCASTS.getByName(slug).command(operation, data, actor));

  const value =
    operation === "get_distribution"
      ? {
          ...Schema.decodeUnknownSync(Schema.JsonObject)(result),
          studioUrl: `${origin}/?show=${slug}&view=distribution`,
        }
      : result;

  return Schema.decodeUnknownSync(outputs[operation])(value);
}

async function transferActor(
  request: Request,
  env: Env,
  slug: string,
  url: URL,
  key: string,
  uploadId: string,
) {
  let actor: Actor | null;
  const stub = env.PODCASTS.getByName(slug);

  if (url.searchParams.has("token")) {
    const access = await stub.transferAccess(key, uploadId, url.searchParams.get("token") ?? "");

    if (!access) {
      return json({ error: "Upload authorization expired." }, 401);
    }

    actor = await env.DIRECTORY.getByName("directory").principal(access.principal);

    if (
      !actor &&
      access.principal === "legacy-agent" &&
      env.MCP_TOKEN &&
      access.legacyEpoch === tokenHash(env.MCP_TOKEN)
    ) {
      actor = {
        id: "legacy-agent",
        kind: "agent",
        source: "legacy",
        grants: [
          {
            id: "legacy",
            principal: "legacy-agent",
            shows: [slug],
            capabilities: ["assets:upload"],
            expiresAt: null,
            revokedAt: null,
          },
        ],
      };
    }

    if (!actor) {
      // Owner-minted transfer tokens carry only this upload's authority. They
      // cannot authorize metadata changes, grants, preview or publication.
      if (access.actorKind !== "owner") {
        return json({ error: "Upload permission revoked." }, 403);
      }

      actor = { id: access.principal, kind: "owner", source: "upload-token", grants: [] };
    }
  } else {
    actor = await actorFor(request, env);
  }

  return actor;
}

function checkLocalOrigin(request: Request, env: Env, actor: Actor) {
  if (
    actor.kind === "owner" &&
    localAuth(request, env) &&
    request.headers.get("origin") !== new URL(request.url).origin
  ) {
    throw fail("Forbidden", "Local owner writes require a matching Origin header.");
  }
}

function authorizeUpload(request: Request, env: Env, url: URL, slug: string, actor: Actor) {
  authorize(actor, "assets:upload", slug, Date.now());

  if (!url.searchParams.has("token")) {
    checkLocalOrigin(request, env, actor);
  }
}

export async function transferRoute(request: Request, env: Env) {
  const url = new URL(request.url);
  const match = /^\/api\/transfers\/([a-z0-9-]+)(?:\/(part|complete))?$/.exec(url.pathname);

  if (!match) {
    return json({ error: "Not found." }, 404);
  }

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "PUT, POST, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "300",
      },
    });
  }

  const stub = env.PODCASTS.getByName(match[1]);
  const key = url.searchParams.get("key") ?? "";
  const uploadId = url.searchParams.get("uploadId") ?? "";
  const actor = await transferActor(request, env, match[1], url, key, uploadId);

  if (actor && "status" in actor) {
    return actor;
  }

  if (!actor) {
    return json({ error: "Authentication required." }, 401);
  }

  authorizeUpload(request, env, url, match[1], actor);
  const action = match[2] ?? "";

  const method = Match.value(action).pipe(
    Match.when("part", () => "PUT"),
    Match.when("complete", () => "POST"),
    Match.orElse(() => "DELETE"),
  );

  if (request.method !== method) {
    const response = json({ error: "Method not allowed." }, 405);
    response.headers.set("Allow", method);

    return response;
  }

  const operation = transferOperation(action, url);
  const claim = await stub.beginTransfer(key, uploadId, actor, operation);

  if (claim.kind === "replayed") {
    const response = json(
      claim.transfer.state === "completed"
        ? { key, bytes: claim.transfer.bytes, type: claim.transfer.type }
        : { aborted: true },
    );

    response.headers.set("Access-Control-Allow-Origin", "*");

    return response;
  }

  try {
    const response = await uploads(request, env, match[1], action, url, false, {
      bytes: claim.transfer.bytes,
      partBytes: claim.transfer.partBytes,
      onCompletionReady: async () => {
        await stub.finishTransfer(key, uploadId, actor, claim.id, { kind: "validated" });
      },
      onInvalidCompletion: async () => {
        await stub.finishTransfer(key, uploadId, actor, claim.id, { kind: "invalidated" });
      },
    });

    await recordUploadResult(
      request,
      env,
      match[1],
      action,
      response,
      claim.transfer,
      actor,
      claim.id,
    );
    response.headers.set("Access-Control-Allow-Origin", "*");

    return response;
  } finally {
    // Only the matching active operation is released. A completed or superseded
    // request cannot undo another request's state, even when its response is lost.
    await stub.finishTransfer(key, uploadId, actor, claim.id, { kind: "failed" });
  }
}

function transferOperation(action: string, url: URL) {
  return Match.value(action).pipe(
    Match.when("part", () => ({
      kind: "part" as const,
      partNumber: Number(url.searchParams.get("part")),
    })),
    Match.when("complete", () => ({ kind: "complete" as const })),
    Match.orElse(() => ({ kind: "abort" as const })),
  );
}

async function recordUploadResult(
  request: Request,
  env: Env,
  slug: string,
  action: string,
  response: Response,
  transfer: Transfer,
  actor: Actor,
  claimId: string,
) {
  const { key, uploadId } = transfer;
  const stub = env.PODCASTS.getByName(slug);

  if (!response.ok) {
    return;
  }

  if (action === "part") {
    await stub.finishTransfer(key, uploadId, actor, claimId, {
      kind: "part_received",
      part: Schema.decodeUnknownSync(
        Schema.Struct({ partNumber: Schema.Number, etag: Schema.String }),
      )(await response.clone().json()),
    });
  }

  if (action === "complete") {
    const object = await env.PRIVATE.get(key, { range: { offset: 0, length: 65_536 } });

    if (!object) {
      throw fail("Precondition", "Completed asset missing.");
    }

    const bytes = new Uint8Array(await object.arrayBuffer());

    try {
      inspectMediaHeader(bytes, transfer.type);
    } catch (error) {
      await stub.finishTransfer(key, uploadId, actor, claimId, { kind: "invalidated" });
      await env.PRIVATE.delete(key);
      throw error;
    }

    await stub.finishTransfer(key, uploadId, actor, claimId, { kind: "completed" });
  }

  if (request.method === "DELETE") {
    await stub.finishTransfer(key, uploadId, actor, claimId, { kind: "aborted" });
  }
}

export async function previewRoute(request: Request, env: Env) {
  const url = new URL(request.url);
  const slug = url.pathname.slice("/api/preview/".length);

  if (!["GET", "HEAD"].includes(request.method) || !/^[a-z0-9-]+$/.test(slug)) {
    return json({ error: "Not found." }, 404);
  }

  const entry = await env.PODCASTS.getByName(slug).previewAccess(
    url.searchParams.get("token") ?? "",
  );

  if (!entry) {
    return json({ error: "Preview expired or unavailable." }, 401);
  }

  const denial = await previewAuthorization(env, slug, entry.principal);

  if (denial) {
    return denial;
  }

  const privateCopy = await env.PRIVATE.head(entry.key);

  return serveObject(
    request,
    privateCopy ? env.PRIVATE : env.PUBLIC,
    privateCopy ? entry.key : publicKey(entry.key),
    true,
  );
}

async function previewAuthorization(env: Env, slug: string, principal: string) {
  if (principal.startsWith("legacy:")) {
    if (!env.MCP_TOKEN || principal !== `legacy:${tokenHash(env.MCP_TOKEN)}`) {
      return json({ error: "Preview permission revoked." }, 403);
    }
  } else if (principal !== "owner") {
    const actor =
      principal === "legacy-agent"
        ? null
        : await env.DIRECTORY.getByName("directory").principal(principal);

    if (!actor || !allowed(actor, "assets:preview", slug, Date.now())) {
      return json({ error: "Preview permission revoked." }, 403);
    }
  }
}

function unwrap(result: Awaited<ReturnType<DurableObjectStub<Podcast>["command"]>>) {
  if (!result.ok) {
    throw new DomainError(result.error);
  }

  return Schema.decodeUnknownSync(Schema.Json)(result.value);
}

export async function operationRoute(request: Request, env: Env, operation: string) {
  try {
    const actor = await actorFor(request, env);

    if (!actor) {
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
    }

    if (!Schema.is(Operation)(operation)) {
      throw fail("NotFound", "Operation not found.");
    }

    if (request.method !== "POST") {
      return json(
        { error: { code: "Validation", message: "Use POST with a JSON input.", retryable: false } },
        405,
      );
    }

    checkLocalOrigin(request, env, actor);

    return json({
      value: await execute(operation, await body(request), actor, env, new URL(request.url).origin),
    });
  } catch (error) {
    const e = remoteError(error) ?? error;

    if (e instanceof DomainError) {
      return json(
        { error: { code: e.code, message: e.message, retryable: e.retryable } },
        errorStatus[e.code],
      );
    }

    if (e instanceof RequestBodyError || Schema.isSchemaError(e)) {
      return json(
        { error: { code: "Validation", message: e.message, retryable: false } },
        e instanceof RequestBodyError ? e.status : 400,
      );
    }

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
