import { Effect, Exit, Schema } from "effect";
import { fail, uploadKeyPattern } from "@podstead/contracts";
import type { Actor, Input } from "@podstead/contracts";
import { authorize, fingerprint } from "@podstead/core";
import { integrationError } from "./errors";
import { tokenHash } from "./grants";
import { publicKey } from "./model";
import { r2Limits, timedR2 } from "./r2-timeouts";
import { TransferRecord, beginTransfer, finishTransfer, transferState } from "./transfer-state";
import type { Transfer, TransferEvent, TransferOperation } from "./transfer-state";
import { startUpload } from "./uploads";

type DocumentRow = { document: string };

export class TransferStore {
  constructor(
    private readonly storage: DurableObjectStorage,
    private readonly getEnv: () => Env,
    private readonly getSlug: () => string,
  ) {}
  prepare(input: Input<"prepare_upload">, actor: Actor) {
    return Effect.gen({ self: this }, function* () {
      yield* Effect.try({
        try: () => authorize(actor, "assets:upload", input.slug, Date.now()),
        catch: integrationError,
      });
      const receipt = fingerprint([actor.id, "prepare_upload", input.idempotencyKey]);
      const hash = fingerprint(input);

      const previous = yield* Effect.try({
        try: () => this.prepared(receipt, hash),
        catch: integrationError,
      });

      if (previous) {
        return previous;
      }

      const env = this.getEnv();

      return yield* Effect.acquireUseRelease(
        startUpload(env, input.slug, input),
        (created) =>
          Effect.try({
            try: () =>
              this.storage.transactionSync(() => {
                const raced = this.prepared(receipt, hash);

                if (raced) {
                  return raced;
                }

                const value: Transfer = {
                  ...created,
                  receipt,
                  fingerprint: hash,
                  principal: actor.id,
                  actorKind: actor.kind,
                  slug: input.slug,
                  type: input.type,
                  bytes: input.bytes,
                  parts: [],
                  state: "uploading",
                  accessToken: crypto.randomUUID() + crypto.randomUUID(),
                  expiresAt: Date.now() + 3_600_000,
                };

                this.storage.sql.exec(
                  "INSERT INTO upload_sessions VALUES (?, ?)",
                  value.key,
                  JSON.stringify(value),
                );

                return value;
              }),
            catch: integrationError,
          }),
        (created, exit) =>
          Exit.isSuccess(exit) && exit.value.key === created.key
            ? Effect.void
            : timedR2(`Cancelling upload ${created.key}`, r2Limits.writeMs, () =>
                env.PRIVATE.resumeMultipartUpload(created.key, created.uploadId).abort(),
              ).pipe(Effect.orDie),
      );
    });
  }
  private prepared(receipt: string, hash: string) {
    const previous = this.storage.sql
      .exec<DocumentRow>(
        "SELECT document FROM upload_sessions WHERE json_extract(document,'$.receipt')=?",
        receipt,
      )
      .toArray()[0];

    if (!previous) {
      return null;
    }

    const saved = Schema.decodeUnknownSync(TransferRecord)(JSON.parse(previous.document));

    if (saved.fingerprint !== hash) {
      throw fail("Conflict", "Upload idempotency key reused with different metadata.");
    }

    saved.expiresAt = Date.now() + 3_600_000;
    this.storage.sql.exec(
      "UPDATE upload_sessions SET document=? WHERE key=?",
      JSON.stringify(saved),
      saved.key,
    );

    return saved;
  }
  access(key: string, uploadId: string, token: string) {
    const row = this.storage.sql
      .exec<DocumentRow>("SELECT document FROM upload_sessions WHERE key=?", key)
      .toArray()[0];

    if (!row) {
      return null;
    }

    const value = Schema.decodeUnknownSync(TransferRecord)(JSON.parse(row.document));

    if (
      value.uploadId !== uploadId ||
      value.expiresAt < Date.now() ||
      tokenHash(value.accessToken) !== tokenHash(token)
    ) {
      return null;
    }

    return {
      principal: value.principal,
      slug: value.slug,
      actorKind: value.actorKind,
    };
  }
  private loadForActor(key: string, uploadId: string, actor: Actor) {
    authorize(actor, "assets:upload", this.getSlug(), Date.now());

    const row = this.storage.sql
      .exec<DocumentRow>("SELECT document FROM upload_sessions WHERE key=?", key)
      .toArray()[0];

    if (!row) {
      throw fail("NotFound", "Upload not found.");
    }

    const value = Schema.decodeUnknownSync(TransferRecord)(JSON.parse(row.document));

    if (value.uploadId !== uploadId || (actor.kind !== "owner" && value.principal !== actor.id)) {
      throw fail("Forbidden", "Upload belongs to another principal.");
    }

    return { ...value, expiresAt: Date.now() + 3_600_000 };
  }
  get(key: string, uploadId: string, actor: Actor) {
    return this.storage.transactionSync(() => {
      const value = this.loadForActor(key, uploadId, actor);
      this.store(value);

      return value;
    });
  }
  begin(key: string, uploadId: string, actor: Actor, operation: TransferOperation) {
    return this.storage.transactionSync(() => {
      const value = this.loadForActor(key, uploadId, actor);
      const claim = beginTransfer(value, operation, Date.now());
      this.store(claim.transfer);

      return claim;
    });
  }
  finish(key: string, uploadId: string, actor: Actor, id: string, event: TransferEvent) {
    return this.storage.transactionSync(() => {
      const value = this.loadForActor(key, uploadId, actor);
      const next = finishTransfer(value, id, event);
      this.store(next);

      return next;
    });
  }
  private store(value: Transfer) {
    transferState(value);
    this.storage.sql.exec(
      "UPDATE upload_sessions SET document=? WHERE key=?",
      JSON.stringify(value),
      value.key,
    );
  }
  preview(key: string, actor: Actor) {
    return Effect.gen({ self: this }, function* () {
      const slug = yield* Effect.try({ try: () => this.getSlug(), catch: integrationError });
      yield* Effect.try({
        try: () => authorize(actor, "assets:preview", slug, Date.now()),
        catch: integrationError,
      });

      if (!uploadKeyPattern(slug).test(key)) {
        return yield* Effect.fail(fail("Forbidden", "Asset is outside this podcast."));
      }

      const env = this.getEnv();

      if (
        !(yield* timedR2(`Checking private ${key}`, r2Limits.lookupMs, () =>
          env.PRIVATE.head(key),
        )) &&
        !(yield* timedR2(`Checking public ${publicKey(key)}`, r2Limits.lookupMs, () =>
          env.PUBLIC.head(publicKey(key)),
        ))
      ) {
        return yield* Effect.fail(fail("NotFound", "Asset not found."));
      }

      const token = crypto.randomUUID() + crypto.randomUUID();
      const expiresAt = Date.now() + 300_000;
      yield* Effect.try({
        try: () =>
          this.storage.sql.exec("DELETE FROM preview_tokens WHERE expires_at<?", Date.now()),
        catch: integrationError,
      });
      yield* Effect.try({
        try: () =>
          this.storage.sql.exec(
            "INSERT INTO preview_tokens VALUES (?, ?, ?, ?)",
            tokenHash(token),
            key,
            actor.kind === "owner" ? "owner" : actor.id,
            expiresAt,
          ),
        catch: integrationError,
      });

      return { token, expiresAt };
    });
  }
  previewAccess(token: string) {
    return (
      this.storage.sql
        .exec<{
          key: string;
          principal: string;
        }>(
          "SELECT key, principal FROM preview_tokens WHERE hash=? AND expires_at>?",
          tokenHash(token),
          Date.now(),
        )
        .toArray()[0] ?? null
    );
  }
}
