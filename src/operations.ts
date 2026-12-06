import { integrationError } from "./errors";
import { rpc } from "./rpc";
import type { Podcast, Transfer } from "./podcast";
import { Effect, Exit, Match, Schema } from "effect";
import {
  DomainError,
  remoteError,
  operations,
  decodeCommand,
  outputs,
  operationNames,
  fail,
  mediaKind,
  Operation,
  transcriptMaxBytes,
  TranscriptType,
} from "@podstead/contracts";
import type { Output, Actor, Input } from "@podstead/contracts";
import { allowed, authorize, readableShows, seesAllShows } from "@podstead/core";
import { identity, localAuth, checkOrigin } from "./auth";
import { body, json, readBytes, serveObject, RequestBodyError } from "./http";
import { uploads } from "./uploads";
import { publicKey } from "./model";
import { progressLimitedBody, r2Limits, timedR2 } from "./r2-timeouts";
import worker from "../apps/worker/package.json" with { type: "json" };
import { oauthActor } from "./oauth";
import { feedbackOn } from "./feedback";
import { authorizeOperation, publishingReport, setAgentMode, updateAccess } from "./publishing";
import { artworkHeaderBytes, inspectMediaHeader, inspectTranscript } from "./media";

export function actorFor(request: Request, env: Env): Effect.Effect<Actor | null, Error> {
  return Effect.gen(function* () {
    yield* Effect.try({ try: () => checkOrigin(request), catch: integrationError });
    const bearer = request.headers.get("authorization");

    if (bearer) {
      if (!bearer.startsWith("Bearer ") || bearer.length > 2000) {
        return null;
      }

      const actor = yield* rpc(() => env.DIRECTORY.getByName("directory").actor(bearer.slice(7)));

      if (actor) {
        return actor;
      }

      return yield* oauthActor(request, env, bearer.slice(7));
    }

    const user = yield* identity(request, env);

    if (!user) {
      return null;
    }

    return yield* rpc(() => env.DIRECTORY.getByName("directory").session(user.email));
  });
}

const contactEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const contactFor = (email: string) => (contactEmail.test(email) ? email : "");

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
  if (seesAllShows(actor)) {
    return rpc(() => directory.list(after));
  }

  return rpc(() => directory.listForShows(readableShows(actor), after));
}

function backupDigest(ndjson: string) {
  return Effect.tryPromise({
    try: () => crypto.subtle.digest("SHA-256", new TextEncoder().encode(ndjson)),
    catch: integrationError,
  }).pipe(
    Effect.map((digest) =>
      Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
    ),
  );
}

function claimRestore(
  directory: ReturnType<Env["DIRECTORY"]["getByName"]>,
  input: Input<"restore_podcast">,
  digest: string,
  actor: Actor,
) {
  if (input.dryRun) {
    return rpc(() => directory.checkRestore(input.slug, digest, actor));
  }

  return rpc(() => directory.claimRestore(input.slug, digest, input.createdAt, actor));
}

function alreadyRestored({
  slug,
  counts,
  verifiedAssets,
}: Output<"restore_podcast">): Output<"restore_podcast"> {
  return {
    slug,
    counts,
    verifiedAssets,
    dryRun: true,
    wouldRegenerateFeed: false,
    wouldRegeneratePage: false,
  };
}

function restoreShow(
  env: Env,
  directory: ReturnType<Env["DIRECTORY"]["getByName"]>,
  input: Input<"restore_podcast">,
  actor: Actor,
) {
  return Effect.gen(function* () {
    const decodeResult = Schema.decodeUnknownEffect(Schema.fromJsonString(outputs.restore_podcast));
    const podcast = env.PODCASTS.getByName(input.slug);
    const archive = input.ndjson;

    const digest = Schema.is(Schema.String)(archive)
      ? yield* backupDigest(archive)
      : yield* rpc(() => podcast.sealRestore(input.slug, archive, actor));

    const claim = yield* claimRestore(directory, input, digest, actor);

    if (claim.kind === "conflict") {
      return yield* Effect.fail(fail("Conflict", claim.message));
    }

    if (claim.kind === "registered") {
      const saved = yield* decodeResult(claim.result);

      if (input.dryRun) {
        return alreadyRestored(saved);
      }

      yield* rpc(() => podcast.resumeRestoredReleases(actor));

      return saved;
    }

    const restoredResult = yield* rpc(() => podcast.restore(input, actor, digest));

    const restored = yield* Effect.try({
      try: () => Schema.decodeUnknownSync(outputs.restore_podcast)(unwrap(restoredResult)),
      catch: integrationError,
    });

    if (input.dryRun) {
      return restored;
    }

    const completed = yield* rpc(() =>
      directory.completeRestore(input.slug, digest, actor, JSON.stringify(restored)),
    );

    yield* rpc(() => podcast.resumeRestoredReleases(actor));

    return yield* decodeResult(completed);
  });
}

const releaseIdOf = (data: Input<Operation>) => ("releaseId" in data ? data.releaseId : undefined);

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
    yield* authorizeOperation(
      env,
      actor,
      operation,
      definition.capability,
      slug,
      releaseIdOf(data),
    );
    const directory = env.DIRECTORY.getByName("directory");

    switch (command.operation) {
      case "send_feedback": {
        const terms = yield* feedbackTerms(env, directory, actor);

        return yield* rpc(() => directory.sendFeedback(command.input, actor, terms));
      }

      case "list_feedback":
      case "delete_feedback": {
        return yield* rpc(() => directory.reviewFeedback(command.operation, command.input, actor));
      }

      case "capabilities": {
        const feedbackEnabled = feedbackOn(env);

        return {
          version: worker.version,
          actor: { id: actor.id, kind: actor.kind },
          operations: operationNames.map((name) => ({
            name,
            description: operations[name].description,
            available:
              allowed(actor, operations[name].capability, slug, Date.now()) &&
              (name !== "send_feedback" || feedbackEnabled),
            capability: operations[name].capability,
            mutates: operations[name].mutates,
          })),
          features: {
            revisions: true,
            releases: true,
            markers: true,
            chapters: true,
            contentLinks: true,
            transcripts: true,
            audioEditing: false,
            agentFeedback: feedbackEnabled,
          },
          scheduleRevocationPolicy:
            "Accepted schedules survive credential revocation; cancel explicitly.",
          publishing: yield* publishingReport(env, actor, slug),
        };
      }

      case "list_collaborators":
        return yield* rpc(() => directory.listCollaborators());
      case "add_collaborator":
        return yield* rpc(() => directory.addCollaborator(command.input, actor.id));
      case "revoke_collaborator":
        return yield* rpc(() => directory.revokeCollaborator(command.input, actor.id));
      case "update_access":
        return yield* updateAccess(env, actor, command.input);
      case "set_agent_mode":
        return yield* setAgentMode(env, actor, command.input);
      case "list_grants": {
        return yield* rpc(() => directory.listGrants());
      }

      case "create_grant": {
        return yield* rpc(() => directory.createGrant(command.input, actor.id));
      }

      case "revoke_grant": {
        return yield* rpc(() => directory.revokeGrant(command.input, actor.id));
      }

      case "list_podcasts":
        return yield* listPodcasts(directory, command.input.after, actor);
      case "stage_restore":
        return yield* rpc(() =>
          env.PODCASTS.getByName(command.input.slug).stageRestore(command.input, actor),
        );
      case "restore_podcast": {
        if (actor.kind !== "owner") {
          return yield* Effect.fail(fail("Forbidden", "Only the owner can restore a podcast."));
        }

        return yield* restoreShow(env, directory, command.input, actor);
      }

      case "create_podcast": {
        const d = command.input;

        const claim = yield* rpc(() => directory.claimCreate(d, actor));

        if (claim.kind === "conflict") {
          return yield* Effect.fail(fail("Conflict", claim.message));
        }

        if (claim.kind === "ready") {
          return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(outputs.create_podcast))(
            claim.result,
          );
        }

        const podcast = env.PODCASTS.getByName(d.slug);
        const creator = yield* rpc(() => directory.creatorEmail(actor));
        yield* rpc(() => podcast.initialize(d.slug, d.title, false, contactFor(creator)));

        const created = yield* Effect.gen(function* () {
          const input_2 = yield* rpc(() =>
            podcast.command(
              "get_podcast",
              { slug: d.slug, after: "" },
              { ...actor, kind: "owner" },
            ),
          );

          return yield* Effect.try({ try: () => unwrap(input_2), catch: integrationError });
        });

        const completed = yield* rpc(() =>
          directory.completeCreate(d, actor, JSON.stringify(created)),
        );

        return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(outputs.create_podcast))(
          completed,
        );
      }

      default:
        break;
    }

    if (!slug || !(yield* rpc(() => directory.exists(slug)))) {
      return yield* Effect.fail(fail("NotFound", "Podcast not found."));
    }

    const podcast = env.PODCASTS.getByName(slug);

    switch (command.operation) {
      case "create_upload_link": {
        return yield* uploadLink(command.input, origin);
      }

      case "prepare_upload":
      case "get_upload": {
        const transfer =
          command.operation === "prepare_upload"
            ? yield* rpc(() => podcast.prepareTransfer(command.input, actor))
            : yield* rpc(() => podcast.transfer(command.input.key, command.input.uploadId, actor));

        const {
          receipt: _receipt,
          fingerprint: _fingerprint,
          principal: _principal,
          actorKind: _actorKind,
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

        const preview = yield* rpc(() => podcast.preview(d.key, actor));

        return {
          url: `${origin}/api/preview/${slug}?token=${encodeURIComponent(preview.token)}`,
          expiresAt: new Date(preview.expiresAt).toISOString(),
        };
      }

      default:
        break;
    }

    const result = yield* Effect.gen(function* () {
      const input_5 = yield* rpc(() =>
        env.PODCASTS.getByName(slug).command(operation, data, actor),
      );

      return yield* Effect.try({ try: () => unwrap(input_5), catch: integrationError });
    });

    return yield* Effect.try({
      try: () => Schema.decodeUnknownSync(outputs[operation])(result),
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
      const access = yield* rpc(() =>
        stub.transferAccess(key, uploadId, url.searchParams.get("token") ?? ""),
      );

      if (!access) {
        return json({ error: "Upload authorization expired." }, 401);
      }

      actor = yield* rpc(() => env.DIRECTORY.getByName("directory").principal(access.principal));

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
    rpc(() => stub.beginTransfer(key, uploadId, actor, operation)),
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

        const response = yield* uploads(request, env, slug, action, url, {
          bytes: claim.transfer.bytes,
          partBytes: claim.transfer.partBytes,
          onCompletionReady: () =>
            rpc(() =>
              stub.finishTransfer(key, uploadId, actor, claim.id, { kind: "validated" }),
            ).pipe(Effect.asVoid),
          onInvalidCompletion: () =>
            rpc(() =>
              stub.finishTransfer(key, uploadId, actor, claim.id, { kind: "invalidated" }),
            ).pipe(Effect.asVoid),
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
    (claim, exit) =>
      claim.kind === "replayed" || (Exit.isSuccess(exit) && exit.value.ok)
        ? Effect.void
        : rpc(() => stub.finishTransfer(key, uploadId, actor, claim.id, { kind: "failed" })).pipe(
            Effect.ignore,
          ),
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
    const result = yield* rpc(() => response.clone().json());

    const part = yield* Schema.decodeUnknownEffect(
      Schema.Struct({ partNumber: Schema.Number, etag: Schema.String }),
    )(result);

    yield* rpc(() =>
      stub.finishTransfer(key, uploadId, actor, claimId, { kind: "part_received", part }),
    );
  }

  if (action === "complete") {
    const type = transfer.type;
    const limit = mediaKind(type) === "transcript" ? transcriptMaxBytes : artworkHeaderBytes;

    const object = yield* timedR2(`Opening upload ${key}`, r2Limits.lookupMs, () =>
      env.PRIVATE.get(key, { range: { offset: 0, length: limit } }),
    );

    if (!object) {
      return yield* fail("Precondition", "Completed asset missing.");
    }

    const buffer =
      (yield* readBytes(
        progressLimitedBody(object.body, `Reading upload ${key}`, r2Limits.chunkMs),
        limit,
      )) ?? new Uint8Array();

    yield* Effect.try({
      try: () =>
        Schema.is(TranscriptType)(type)
          ? inspectTranscript(buffer, type)
          : inspectMediaHeader(buffer, type),
      catch: integrationError,
    }).pipe(
      Effect.catch((error) =>
        Effect.gen(function* () {
          yield* rpc(() =>
            stub.finishTransfer(key, uploadId, actor, claimId, { kind: "invalidated" }),
          );
          yield* timedR2(`Removing upload ${key}`, r2Limits.writeMs, () => env.PRIVATE.delete(key));

          return yield* Effect.fail(error);
        }),
      ),
    );
    yield* rpc(() => stub.finishTransfer(key, uploadId, actor, claimId, { kind: "completed" }));
  }

  if (request.method === "DELETE") {
    yield* rpc(() => stub.finishTransfer(key, uploadId, actor, claimId, { kind: "aborted" }));
  }
}, Effect.scoped);

export function previewRoute(request: Request, env: Env) {
  return Effect.gen(function* () {
    const url = new URL(request.url);
    const slug = url.pathname.slice("/api/preview/".length);

    if (!["GET", "HEAD"].includes(request.method) || !/^[a-z0-9-]+$/.test(slug)) {
      return json({ error: "Not found." }, 404);
    }

    const entry = yield* rpc(() =>
      env.PODCASTS.getByName(slug).previewAccess(url.searchParams.get("token") ?? ""),
    );

    if (!entry) {
      return json({ error: "Preview expired or unavailable." }, 401);
    }

    const denial = yield* previewAuthorization(env, slug, entry.principal);

    if (denial) {
      return denial;
    }

    const privateCopy = yield* timedR2(`Checking private ${entry.key}`, r2Limits.lookupMs, () =>
      env.PRIVATE.head(entry.key),
    );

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
    if (principal === "owner") {
      return;
    }

    const actor = yield* rpc(() => env.DIRECTORY.getByName("directory").principal(principal));

    if (!actor || !allowed(actor, "assets:preview", slug, Date.now())) {
      return json({ error: "Preview permission revoked." }, 403);
    }
  });
}

const showTerms = (env: Env, slug: string, actor: Actor) =>
  rpc(() => env.PODCASTS.getByName(slug).command("get_podcast", { slug }, actor)).pipe(
    Effect.flatMap((result) =>
      Effect.try({
        try: () => Schema.decodeUnknownSync(outputs.get_podcast)(unwrap(result)),
        catch: integrationError,
      }),
    ),
    Effect.map((details) => [
      slug,
      details.show.title,
      details.show.author,
      ...details.episodes.map((episode) => episode.title),
    ]),
    Effect.orElseSucceed((): Array<string> => [slug]),
  );

function feedbackTerms(
  env: Env,
  directory: ReturnType<Env["DIRECTORY"]["getByName"]>,
  actor: Actor,
) {
  return listPodcasts(directory, "", actor).pipe(
    Effect.map((page) => page.items.slice(0, 25).map((item) => item.slug)),
    Effect.orElseSucceed((): Array<string> => []),
    Effect.flatMap((slugs) =>
      Effect.forEach(slugs, (slug) => showTerms(env, slug, actor), { concurrency: 5 }),
    ),
    Effect.map((terms) => terms.flat()),
  );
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

    const bodyLimit = Match.value(operation).pipe(
      Match.when("restore_podcast", () => 16 * 1024 * 1024),
      Match.when("stage_restore", () => 512 * 1024),
      Match.orElse(() => 128 * 1024),
    );

    return json({
      value: yield* execute(
        operation,
        yield* body(request, bodyLimit),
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

function uploadLink(input: Input<"create_upload_link">, origin: string) {
  if (input.target === "audio" && !input.id) {
    return Effect.fail(fail("Validation", "Pass the episode id to upload its audio."));
  }

  const params = new URLSearchParams({ slug: input.slug, target: input.target });
  const id = input.target === "audio" ? (input.id ?? null) : null;

  if (id) {
    params.set("id", id);
  }

  return Effect.succeed({
    url: `${origin}/upload/?${params.toString()}`,
    slug: input.slug,
    target: input.target,
    id,
  });
}
