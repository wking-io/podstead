import { integrationError } from "./errors";
import type { Podcast, Transfer } from "./podcast";
import { tokenHash } from "./grants";
import { Effect, Match, Schema } from "effect";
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
} from "@podstead/contracts";
import type { Output, Actor } from "@podstead/contracts";
import { allowed, authorize } from "@podstead/core";
import { agentAuthorized, identity, localAuth, checkOrigin } from "./auth";
import { body, json, readBytes, serveObject, RequestBodyError } from "./http";
import { uploads } from "./uploads";
import { publicKey } from "./model";
import { registry } from "../packages/ui/src/registry";
import { oauthActor } from "./oauth";
import { feedbackPolicy } from "./feedback";
import { inspectMediaHeader } from "./media";

export function actorFor(request: Request, env: Env): Effect.Effect<Actor | null, Error> {
  return Effect.gen(function* () {
    yield* Effect.try({ try: () => checkOrigin(request), catch: integrationError });
    const bearer = request.headers.get("authorization");

    if (bearer) {
      if (!bearer.startsWith("Bearer ") || bearer.length > 2000) {
        return null;
      }

      const actor = yield* Effect.tryPromise({
        try: () => Promise.resolve(env.DIRECTORY.getByName("directory").actor(bearer.slice(7))),
        catch: integrationError,
      });

      if (actor) {
        return actor;
      }

      if (agentAuthorized(request, env)) {
        const shows: Array<string> = [];
        let after = "";

        do {
          const page = yield* Effect.tryPromise({
            try: () => Promise.resolve(env.DIRECTORY.getByName("directory").list(after)),
            catch: integrationError,
          });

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

      return yield* oauthActor(request, env, bearer.slice(7));
    }

    const user = yield* identity(request, env);

    if (!user) {
      return null;
    }

    return { id: user.email, kind: "owner", source: "api", grants: [] };
  });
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

function listPodcasts(
  directory: ReturnType<Env["DIRECTORY"]["getByName"]>,
  after: string,
  actor: Actor,
) {
  return Effect.gen(function* () {
    if (actor.kind === "owner") {
      return yield* Effect.tryPromise({
        try: () => Promise.resolve(directory.list(after)),
        catch: integrationError,
      });
    }

    const items: Array<{
      slug: string;
      createdAt: string;
    }> = [];

    let cursor = after;

    do {
      const page = yield* Effect.tryPromise({
        try: () => Promise.resolve(directory.list(cursor)),
        catch: integrationError,
      });

      items.push(
        ...page.items.filter((show) => allowed(actor, "podcasts:read", show.slug, Date.now())),
      );
      cursor = page.next ?? "";
    } while (cursor && items.length < 51);

    return { items: items.slice(0, 50), next: items.length > 50 ? items[49].slug : null };
  });
}

export function execute(
  operation: Operation,
  raw: Schema.Json,
  actor: Actor,
  env: Env,
  origin: string,
): Effect.Effect<Output<Operation>, Error> {
  return Effect.gen(function* () {
    const definition = operations[operation];

    const command = yield* Effect.try({
      try: () => decodeCommand(operation, raw),
      catch: integrationError,
    });

    const data = command.input;
    const slug = "slug" in data ? data.slug : undefined;
    yield* Effect.try({
      try: () => authorize(actor, definition.capability, slug, Date.now()),
      catch: integrationError,
    });
    const directory = env.DIRECTORY.getByName("directory");

    switch (command.operation) {
      case "feedback_policy": {
        return feedbackPolicy(env);
      }

      case "prepare_ui_feedback": {
        return yield* Effect.tryPromise({
          try: () => Promise.resolve(directory.prepareFeedback(command.input, actor)),
          catch: integrationError,
        });
      }

      case "list_ui_feedback":
      case "delete_ui_feedback": {
        return yield* Effect.tryPromise({
          try: () =>
            Promise.resolve(directory.reviewFeedback(command.operation, command.input, actor)),
          catch: integrationError,
        });
      }

      case "list_views": {
        const query = command.input.query.toLowerCase();

        return yield* Effect.try({
          try: () =>
            Schema.decodeUnknownSync(outputs.list_views)({
              ...registry,
              views: registry.views.filter((v) =>
                `${v.id} ${v.purpose}`.toLowerCase().includes(query),
              ),
              components: registry.components.filter((c) =>
                `${c.id} ${c.purpose}`.toLowerCase().includes(query),
              ),
            }),
          catch: integrationError,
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
          feedback: yield* Effect.tryPromise({
            try: () => Promise.resolve(directory.feedbackContext(d, actor)),
            catch: integrationError,
          }),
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
        return yield* Effect.tryPromise({
          try: () => Promise.resolve(directory.listGrants()),
          catch: integrationError,
        });
      }

      case "create_grant": {
        return yield* Effect.tryPromise({
          try: () => Promise.resolve(directory.createGrant(command.input, actor.id)),
          catch: integrationError,
        });
      }

      case "revoke_grant": {
        return yield* Effect.tryPromise({
          try: () => Promise.resolve(directory.revokeGrant(command.input, actor.id)),
          catch: integrationError,
        });
      }

      case "list_podcasts":
        return yield* listPodcasts(directory, command.input.after, actor);
      case "create_podcast": {
        const d = command.input;

        const claim = yield* Effect.tryPromise({
          try: () => Promise.resolve(directory.claimCreate(d, actor)),
          catch: integrationError,
        });

        if (claim.kind === "conflict") {
          return yield* Effect.fail(fail("Conflict", claim.message));
        }

        if (claim.kind === "ready") {
          return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(outputs.create_podcast))(
            claim.result,
          );
        }

        const podcast = env.PODCASTS.getByName(d.slug);
        yield* Effect.tryPromise({
          try: () => Promise.resolve(podcast.initialize(d.slug, d.title, false)),
          catch: integrationError,
        });

        const created = yield* Effect.gen(function* () {
          const input_2 = yield* Effect.tryPromise({
            try: () =>
              Promise.resolve(
                podcast.command(
                  "get_podcast",
                  { slug: d.slug, after: "" },
                  { ...actor, kind: "owner" },
                ),
              ),
            catch: integrationError,
          });

          return yield* Effect.try({ try: () => unwrap(input_2), catch: integrationError });
        });

        const completed = yield* Effect.tryPromise({
          try: () => Promise.resolve(directory.completeCreate(d, actor, JSON.stringify(created))),
          catch: integrationError,
        });

        return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(outputs.create_podcast))(
          completed,
        );
      }

      default:
        break;
    }

    if (
      !slug ||
      !(yield* Effect.tryPromise({
        try: () => Promise.resolve(directory.exists(slug)),
        catch: integrationError,
      }))
    ) {
      return yield* Effect.fail(fail("NotFound", "Podcast not found."));
    }

    const podcast = env.PODCASTS.getByName(slug);

    switch (command.operation) {
      case "prepare_upload":
      case "get_upload": {
        const transfer =
          command.operation === "prepare_upload"
            ? yield* Effect.tryPromise({
                try: () => Promise.resolve(podcast.prepareTransfer(command.input, actor)),
                catch: integrationError,
              })
            : yield* Effect.tryPromise({
                try: () =>
                  Promise.resolve(
                    podcast.transfer(command.input.key, command.input.uploadId, actor),
                  ),
                catch: integrationError,
              });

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

        const preview = yield* Effect.tryPromise({
          try: () => Promise.resolve(podcast.preview(d.key, actor)),
          catch: integrationError,
        });

        return {
          url: `${origin}/api/preview/${slug}?token=${encodeURIComponent(preview.token)}`,
          expiresAt: new Date(preview.expiresAt).toISOString(),
        };
      }

      default:
        break;
    }

    const result = yield* Effect.gen(function* () {
      const input_5 = yield* Effect.tryPromise({
        try: () => Promise.resolve(env.PODCASTS.getByName(slug).command(operation, data, actor)),
        catch: integrationError,
      });

      return yield* Effect.try({ try: () => unwrap(input_5), catch: integrationError });
    });

    const value =
      operation === "get_distribution"
        ? {
            ...(yield* Effect.try({
              try: () => Schema.decodeUnknownSync(Schema.JsonObject)(result),
              catch: integrationError,
            })),
            studioUrl: `${origin}/?show=${slug}&view=distribution`,
          }
        : result;

    return yield* Effect.try({
      try: () => Schema.decodeUnknownSync(outputs[operation])(value),
      catch: integrationError,
    });
  });
}

function transferActor(
  request: Request,
  env: Env,
  slug: string,
  url: URL,
  key: string,
  uploadId: string,
) {
  return Effect.gen(function* () {
    let actor: Actor | null;
    const stub = env.PODCASTS.getByName(slug);

    if (url.searchParams.has("token")) {
      const access = yield* Effect.tryPromise({
        try: () =>
          Promise.resolve(stub.transferAccess(key, uploadId, url.searchParams.get("token") ?? "")),
        catch: integrationError,
      });

      if (!access) {
        return json({ error: "Upload authorization expired." }, 401);
      }

      actor = yield* Effect.tryPromise({
        try: () =>
          Promise.resolve(env.DIRECTORY.getByName("directory").principal(access.principal)),
        catch: integrationError,
      });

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
        if (access.actorKind !== "owner") {
          return json({ error: "Upload permission revoked." }, 403);
        }

        actor = { id: access.principal, kind: "owner", source: "upload-token", grants: [] };
      }
    } else {
      actor = yield* actorFor(request, env);
    }

    return actor;
  });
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

export const transferRoute = Effect.fn(function* (request: Request, env: Env) {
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

  const slug = match[1];
  const stub = env.PODCASTS.getByName(slug);
  const key = url.searchParams.get("key") ?? "";
  const uploadId = url.searchParams.get("uploadId") ?? "";
  const actor = yield* transferActor(request, env, slug, url, key, uploadId);

  if (actor && "status" in actor) {
    return actor;
  }

  if (!actor) {
    return json({ error: "Authentication required." }, 401);
  }

  yield* Effect.try({
    try: () => authorizeUpload(request, env, url, slug, actor),
    catch: integrationError,
  });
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

  return yield* Effect.acquireUseRelease(
    Effect.tryPromise({
      try: () => Promise.resolve(stub.beginTransfer(key, uploadId, actor, operation)),
      catch: integrationError,
    }),
    (claim) =>
      Effect.gen(function* () {
        if (claim.kind === "replayed") {
          const response = json(
            claim.transfer.state === "completed"
              ? { key, bytes: claim.transfer.bytes, type: claim.transfer.type }
              : { aborted: true },
          );

          response.headers.set("Access-Control-Allow-Origin", "*");

          return response;
        }

        const response = yield* uploads(request, env, slug, action, url, false, {
          bytes: claim.transfer.bytes,
          partBytes: claim.transfer.partBytes,
          onCompletionReady: () =>
            Effect.tryPromise({
              try: () =>
                Promise.resolve(
                  stub.finishTransfer(key, uploadId, actor, claim.id, { kind: "validated" }),
                ),
              catch: integrationError,
            }).pipe(Effect.asVoid),
          onInvalidCompletion: () =>
            Effect.tryPromise({
              try: () =>
                Promise.resolve(
                  stub.finishTransfer(key, uploadId, actor, claim.id, { kind: "invalidated" }),
                ),
              catch: integrationError,
            }).pipe(Effect.asVoid),
        });

        yield* recordUploadResult(
          request,
          env,
          slug,
          action,
          response,
          claim.transfer,
          actor,
          claim.id,
        );
        response.headers.set("Access-Control-Allow-Origin", "*");

        return response;
      }),
    (claim) =>
      claim.kind === "replayed"
        ? Effect.void
        : Effect.tryPromise({
            try: () =>
              Promise.resolve(
                stub.finishTransfer(key, uploadId, actor, claim.id, { kind: "failed" }),
              ),
            catch: integrationError,
          }).pipe(Effect.orDie),
  );
});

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

const recordUploadResult = Effect.fn(function* (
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
    const result = yield* Effect.tryPromise({
      try: () => Promise.resolve(response.clone().json()),
      catch: integrationError,
    });

    const part = yield* Schema.decodeUnknownEffect(
      Schema.Struct({ partNumber: Schema.Number, etag: Schema.String }),
    )(result);

    yield* Effect.tryPromise({
      try: () =>
        Promise.resolve(
          stub.finishTransfer(key, uploadId, actor, claimId, { kind: "part_received", part }),
        ),
      catch: integrationError,
    });
  }

  if (action === "complete") {
    const object = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () => env.PRIVATE.get(key, { range: { offset: 0, length: 65_536 } }),
        catch: integrationError,
      }),
      (object) =>
        object
          ? Effect.tryPromise({ try: () => object.body.cancel(), catch: integrationError }).pipe(
              Effect.ignore,
            )
          : Effect.void,
    );

    if (!object) {
      return yield* fail("Precondition", "Completed asset missing.");
    }

    const buffer = (yield* readBytes(object.body, 65_536)) ?? new Uint8Array();

    yield* Effect.try({
      try: () => inspectMediaHeader(buffer, transfer.type),
      catch: integrationError,
    }).pipe(
      Effect.catch((error) =>
        Effect.gen(function* () {
          yield* Effect.tryPromise({
            try: () =>
              Promise.resolve(
                stub.finishTransfer(key, uploadId, actor, claimId, { kind: "invalidated" }),
              ),
            catch: integrationError,
          });
          yield* Effect.tryPromise({
            try: () => Promise.resolve(env.PRIVATE.delete(key)),
            catch: integrationError,
          });

          return yield* Effect.fail(error);
        }),
      ),
    );
    yield* Effect.tryPromise({
      try: () =>
        Promise.resolve(stub.finishTransfer(key, uploadId, actor, claimId, { kind: "completed" })),
      catch: integrationError,
    });
  }

  if (request.method === "DELETE") {
    yield* Effect.tryPromise({
      try: () =>
        Promise.resolve(stub.finishTransfer(key, uploadId, actor, claimId, { kind: "aborted" })),
      catch: integrationError,
    });
  }
}, Effect.scoped);

export function previewRoute(request: Request, env: Env) {
  return Effect.gen(function* () {
    const url = new URL(request.url);
    const slug = url.pathname.slice("/api/preview/".length);

    if (!["GET", "HEAD"].includes(request.method) || !/^[a-z0-9-]+$/.test(slug)) {
      return json({ error: "Not found." }, 404);
    }

    const entry = yield* Effect.tryPromise({
      try: () =>
        Promise.resolve(
          env.PODCASTS.getByName(slug).previewAccess(url.searchParams.get("token") ?? ""),
        ),
      catch: integrationError,
    });

    if (!entry) {
      return json({ error: "Preview expired or unavailable." }, 401);
    }

    const denial = yield* previewAuthorization(env, slug, entry.principal);

    if (denial) {
      return denial;
    }

    const privateCopy = yield* Effect.tryPromise({
      try: () => Promise.resolve(env.PRIVATE.head(entry.key)),
      catch: integrationError,
    });

    return yield* serveObject(
      request,
      privateCopy ? env.PRIVATE : env.PUBLIC,
      privateCopy ? entry.key : publicKey(entry.key),
      true,
    );
  });
}

function previewAuthorization(env: Env, slug: string, principal: string) {
  return Effect.gen(function* () {
    if (principal.startsWith("legacy:")) {
      if (!env.MCP_TOKEN || principal !== `legacy:${tokenHash(env.MCP_TOKEN)}`) {
        return json({ error: "Preview permission revoked." }, 403);
      }
    } else if (principal !== "owner") {
      const actor =
        principal === "legacy-agent"
          ? null
          : yield* Effect.tryPromise({
              try: () => Promise.resolve(env.DIRECTORY.getByName("directory").principal(principal)),
              catch: integrationError,
            });

      if (!actor || !allowed(actor, "assets:preview", slug, Date.now())) {
        return json({ error: "Preview permission revoked." }, 403);
      }
    }
  });
}

function unwrap(result: Awaited<ReturnType<DurableObjectStub<Podcast>["command"]>>) {
  if (!result.ok) {
    throw new DomainError(result.error);
  }

  return Schema.decodeUnknownSync(Schema.Json)(result.value);
}

export function operationRoute(request: Request, env: Env, operation: string) {
  return Effect.gen(function* () {
    const actor = yield* actorFor(request, env);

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
      return yield* fail("NotFound", "Operation not found.");
    }

    if (request.method !== "POST") {
      return json(
        { error: { code: "Validation", message: "Use POST with a JSON input.", retryable: false } },
        405,
      );
    }

    yield* Effect.try({
      try: () => checkLocalOrigin(request, env, actor),
      catch: integrationError,
    });

    return json({
      value: yield* execute(
        operation,
        yield* body(request),
        actor,
        env,
        new URL(request.url).origin,
      ),
    });
  }).pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        const value = remoteError(error) ?? error;

        if (value instanceof DomainError) {
          return json(
            { error: { code: value.code, message: value.message, retryable: value.retryable } },
            errorStatus[value.code],
          );
        }

        if (value instanceof RequestBodyError || Schema.isSchemaError(value)) {
          return json(
            { error: { code: "Validation", message: value.message, retryable: false } },
            value instanceof RequestBodyError ? value.status : 400,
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
      }),
    ),
  );
}
