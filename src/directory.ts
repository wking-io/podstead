import { DurableObject } from "cloudflare:workers";
import { Effect, Schema } from "effect";
import { fail, operations } from "@podstead/contracts";
import type { Actor, AgentMode, Input } from "@podstead/contracts";
import { authorize, fingerprint } from "@podstead/core";
import { integrationError } from "./errors";
import { FeedbackStore } from "./feedback";
import { GrantStore } from "./grants";
import { revokeOAuthGrants } from "./oauth";
import { rpcAsync, rpcSync } from "./rpc";
import { upgradeStoredReply } from "@podstead/worker/storage/stored-show";

const createReceipt = Schema.Struct({ result: Schema.NullOr(Schema.String) });

function creationState(document: string) {
  const { result } = Schema.decodeUnknownSync(createReceipt)(JSON.parse(document));

  return result === null
    ? { kind: "initializing" as const }
    : { kind: "ready" as const, result: upgradedCreation(result) };
}

function upgradedCreation(result: string) {
  const reply = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(result);

  return JSON.stringify(upgradeStoredReply("create_podcast", reply));
}

type RestoreRecord = { digest: string; createdAt: string; document: string };

function restoreState(record: RestoreRecord) {
  const { result } = Schema.decodeUnknownSync(createReceipt)(JSON.parse(record.document));

  return result === null ? { kind: "claimed" as const } : { kind: "registered" as const, result };
}

function restoreConflict(message: string) {
  return { kind: "conflict" as const, message };
}

function authorizeRestore(actor: Actor) {
  if (actor.kind !== "owner") {
    throw fail("Forbidden", "Only the owner can restore a podcast.");
  }
}

export class Directory extends DurableObject<Env> {
  private grants: GrantStore;
  private feedback: FeedbackStore;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS shows (slug TEXT PRIMARY KEY, createdAt TEXT NOT NULL)",
    );
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS restore_claims (slug TEXT PRIMARY KEY, digest TEXT NOT NULL, createdAt TEXT NOT NULL, document TEXT NOT NULL)",
    );
    this.grants = new GrantStore(ctx.storage.sql);
    this.feedback = new FeedbackStore(ctx.storage);
  }
  sendFeedback(input: Input<"send_feedback">, actor: Actor, terms: ReadonlyArray<string>) {
    return rpcAsync(
      Effect.gen({ self: this }, function* () {
        const result = yield* Effect.try({
          try: () =>
            this.ctx.storage.transactionSync(() =>
              this.feedback.send(input, actor, this.env, [...terms, ...this.slugs()]),
            ),
          catch: integrationError,
        });

        yield* this.feedback.scheduleDelivery();

        return result;
      }),
    );
  }
  reviewFeedback(
    operation: "list_feedback" | "delete_feedback",
    input: Input<typeof operation>,
    actor: Actor,
  ) {
    return rpcSync(() => {
      if (actor.kind !== "owner") {
        throw fail("Forbidden", "Only the owner can manage agent feedback.");
      }

      if (operation === "list_feedback") {
        return this.feedback.list(
          Schema.decodeUnknownSync(operations.list_feedback.input)(input).after,
        );
      }

      return this.feedback.remove(
        Schema.decodeUnknownSync(operations.delete_feedback.input)(input).id,
      );
    });
  }
  private slugs() {
    return this.ctx.storage.sql
      .exec<{ slug: string }>("SELECT slug FROM shows")
      .toArray()
      .map((row) => row.slug);
  }
  alarm() {
    return Effect.runPromise(
      Effect.gen({ self: this }, function* () {
        yield* this.feedback.alarm(this.env);
      }),
    );
  }
  actor(token: string) {
    return this.grants.actor(token);
  }
  principal(id: string) {
    return this.grants.principal(id);
  }
  session(email: string): Actor | null {
    if (email.toLowerCase() === this.env.OWNER_EMAIL.toLowerCase()) {
      return { id: email.toLowerCase(), kind: "owner", source: "api", grants: [] };
    }

    return this.grants.collaborators.session(email);
  }
  listCollaborators() {
    return this.grants.collaborators.list();
  }
  addCollaborator(input: Input<"add_collaborator">, actor: string) {
    return rpcSync(() =>
      this.ctx.storage.transactionSync(() => {
        for (const slug of input.shows) {
          if (!this.exists(slug)) {
            throw fail("NotFound", "Podcast not found.");
          }
        }

        return this.grants.collaborators.add(input, actor, this.env.OWNER_EMAIL);
      }),
    );
  }
  revokeCollaborator(input: Input<"revoke_collaborator">, actor: string) {
    return rpcAsync(
      Effect.gen({ self: this }, function* () {
        const { revoked, oauthGrants } = yield* Effect.try({
          try: () =>
            this.ctx.storage.transactionSync(() => {
              const revoked = this.grants.collaborators.revoke(input, actor);
              const revokedAt = revoked.revokedAt ?? new Date().toISOString();
              this.grants.revokeCollaboratorGrants(revoked.id, revokedAt);
              const oauthGrants = this.grants.oauthGrantsForCollaborator(revoked.id);

              return { revoked, oauthGrants };
            }),
          catch: integrationError,
        });

        const byUser = new Map<string, Set<string>>();

        for (const item of oauthGrants) {
          const existing = byUser.get(item.oauth_user) ?? new Set<string>();
          existing.add(item.id);
          byUser.set(item.oauth_user, existing);
        }

        for (const [userId, grantIds] of byUser) {
          yield* revokeOAuthGrants(this.env, userId, grantIds).pipe(
            Effect.tapError((error) =>
              Effect.logWarning("Failed to revoke collaborator OAuth grants", {
                collaboratorId: revoked.id,
                userId,
                error: error.message,
              }),
            ),
            Effect.ignore,
          );
        }

        return revoked;
      }),
    );
  }
  connectionGrant(input: Input<"create_grant">, email: string) {
    return rpcSync(() =>
      this.ctx.storage.transactionSync(() => {
        const actor = this.session(email);

        if (!actor) {
          throw fail("Forbidden", "This account has no podcast access.");
        }

        if (input.allShows && actor.kind !== "owner") {
          throw fail("Forbidden", "Only the owner can connect an agent to every show.");
        }

        for (const slug of input.shows) {
          authorize(actor, "podcasts:read", slug, Date.now());
        }

        for (const capability of input.capabilities) {
          if (!input.shows.length) {
            authorize(actor, capability, undefined, Date.now());
          }

          for (const slug of input.shows) {
            authorize(actor, capability, slug, Date.now());
          }
        }

        return this.grants.createConnection(
          input,
          actor.id,
          email,
          actor.kind === "collaborator" ? actor.id : undefined,
        );
      }),
    );
  }
  creatorEmail(actor: Actor) {
    if (actor.kind === "owner") {
      return actor.id;
    }

    if (actor.kind === "collaborator") {
      return this.grants.collaborators.email(actor.id);
    }

    const root = actor.grants.find((grant) => grant.id === actor.id);

    return root?.collaboratorId
      ? this.grants.collaborators.email(root.collaboratorId)
      : this.env.OWNER_EMAIL;
  }
  agentMode(fallback: AgentMode) {
    return this.grants.agentMode(fallback);
  }
  setAgentMode(mode: AgentMode) {
    return rpcSync(() => this.grants.setAgentMode(mode));
  }
  updateAccess(input: Input<"update_access">, principal: string, fallback: AgentMode) {
    return rpcSync(() =>
      this.ctx.storage.transactionSync(() => {
        const mode = this.grants.agentMode(fallback);

        return { mode, grant: this.grants.updateAccess(input, principal, mode) };
      }),
    );
  }
  listGrants() {
    return this.grants.list();
  }
  createGrant(input: Input<"create_grant">, actor: string) {
    return rpcSync(() => this.ctx.storage.transactionSync(() => this.grants.create(input, actor)));
  }
  revokeGrant(input: Input<"revoke_grant">, actor: string) {
    return rpcAsync(
      Effect.gen({ self: this }, function* () {
        const { revoked, oauthUser } = yield* Effect.try({
          try: () =>
            this.ctx.storage.transactionSync(() => {
              const revoked = this.grants.revoke(input, actor);
              const oauthUser = this.grants.oauthUser(revoked.id);

              return { revoked, oauthUser };
            }),
          catch: integrationError,
        });

        if (oauthUser) {
          yield* revokeOAuthGrants(this.env, oauthUser, new Set([revoked.id])).pipe(
            Effect.tapError((error) =>
              Effect.logWarning("Failed to revoke OAuth grant", {
                grantId: revoked.id,
                userId: oauthUser,
                error: error.message,
              }),
            ),
            Effect.ignore,
          );
        }

        return revoked;
      }),
    );
  }
  claimCreate(input: Input<"create_podcast">, actor: Actor) {
    return this.ctx.storage.transactionSync(() => {
      authorize(actor, "podcasts:create", input.slug, Date.now());
      const key = fingerprint([actor.id, "create_podcast", input.slug, input.idempotencyKey]);

      const previous = this.ctx.storage.sql
        .exec<{
          fingerprint: string;
          document: string;
        }>("SELECT fingerprint,document FROM installation_receipts WHERE key=?", key)
        .toArray()[0];

      if (previous) {
        if (previous.fingerprint !== fingerprint(input)) {
          return {
            kind: "conflict" as const,
            message: "Idempotency key reused with different input.",
          };
        }

        return creationState(previous.document);
      }

      if (this.exists(input.slug)) {
        return {
          kind: "conflict" as const,
          message: "A podcast with this address already exists.",
        };
      }

      if (this.restoreRecord(input.slug)) {
        return {
          kind: "conflict" as const,
          message: "An unfinished restore holds this address. Run the restore again to finish it.",
        };
      }

      this.ctx.storage.sql.exec(
        "INSERT INTO shows VALUES (?, ?)",
        input.slug,
        new Date().toISOString(),
      );

      if (actor.kind === "agent") {
        this.grants.grantCreatedShow(actor.id, input.slug);
      }

      this.ctx.storage.sql.exec(
        "INSERT INTO installation_receipts VALUES (?, ?, ?)",
        key,
        fingerprint(input),
        JSON.stringify({ result: null }),
      );

      return { kind: "initializing" as const };
    });
  }
  completeCreate(input: Input<"create_podcast">, actor: Actor, result: string): string {
    return this.ctx.storage.transactionSync(() => {
      authorize(actor, "podcasts:create", input.slug, Date.now());
      const key = fingerprint([actor.id, "create_podcast", input.slug, input.idempotencyKey]);

      const prior = this.ctx.storage.sql
        .exec<{
          document: string;
        }>("SELECT document FROM installation_receipts WHERE key=?", key)
        .one();

      const saved = creationState(prior.document);

      if (saved.kind === "ready") {
        return saved.result;
      }

      this.ctx.storage.sql.exec(
        "UPDATE installation_receipts SET document=? WHERE key=?",
        JSON.stringify({ result }),
        key,
      );

      return result;
    });
  }
  exists(slug: string) {
    return (
      this.ctx.storage.sql.exec("SELECT slug FROM shows WHERE slug = ?", slug).toArray().length > 0
    );
  }
  checkRestore(slug: string, digest: string, actor: Actor) {
    return rpcSync(() => {
      authorizeRestore(actor);

      return this.restoreDecision(slug, digest);
    });
  }
  claimRestore(slug: string, digest: string, createdAt: string | undefined, actor: Actor) {
    return rpcSync(() =>
      this.ctx.storage.transactionSync(() => {
        authorizeRestore(actor);
        const decision = this.restoreDecision(slug, digest);

        if (decision.kind === "conflict" || decision.kind === "registered") {
          return decision;
        }

        this.ctx.storage.sql.exec(
          "INSERT OR REPLACE INTO restore_claims VALUES (?, ?, ?, ?)",
          slug,
          digest,
          createdAt ?? this.restoreRecord(slug)?.createdAt ?? new Date().toISOString(),
          JSON.stringify({ result: null }),
        );

        return { kind: "claimed" as const };
      }),
    );
  }
  completeRestore(slug: string, digest: string, actor: Actor, result: string) {
    return rpcSync(() =>
      this.ctx.storage.transactionSync(() => {
        authorizeRestore(actor);
        const record = this.restoreRecord(slug);

        if (record?.digest !== digest) {
          throw fail("Conflict", "This restore was replaced. Run the restore again.");
        }

        const saved = restoreState(record);

        if (saved.kind === "registered") {
          return saved.result;
        }

        this.ctx.storage.sql.exec(
          "INSERT INTO shows (slug, createdAt) SELECT slug, createdAt FROM restore_claims WHERE slug=?",
          slug,
        );

        this.ctx.storage.sql.exec(
          "UPDATE restore_claims SET document=? WHERE slug=?",
          JSON.stringify({ result }),
          slug,
        );

        return result;
      }),
    );
  }
  private restoreRecord(slug: string): RestoreRecord | undefined {
    return this.ctx.storage.sql
      .exec<RestoreRecord>(
        "SELECT digest, createdAt, document FROM restore_claims WHERE slug=?",
        slug,
      )
      .toArray()[0];
  }
  private restoreDecision(slug: string, digest: string) {
    const record = this.restoreRecord(slug);

    if (!record) {
      return this.exists(slug)
        ? restoreConflict("A podcast with this address already exists.")
        : { kind: "absent" as const };
    }

    const saved = restoreState(record);

    if (saved.kind === "registered" && record.digest !== digest) {
      return restoreConflict("A podcast with this address already exists.");
    }

    return saved;
  }
  listForShows(slugs: ReadonlyArray<string>, after = "") {
    if (!slugs.length) {
      return { items: [], next: null };
    }

    const rows = this.ctx.storage.sql
      .exec<{
        slug: string;
        createdAt: string;
      }>(
        "SELECT shows.slug, shows.createdAt FROM shows JOIN json_each(?) AS allowed ON shows.slug = allowed.value WHERE shows.slug > ? ORDER BY shows.slug LIMIT 51",
        JSON.stringify([...new Set(slugs)]),
        after,
      )
      .toArray();

    const items = rows.slice(0, 50);

    return {
      items,
      next: rows.length > 50 ? (items.at(-1)?.slug ?? null) : null,
    };
  }
  list(after = "") {
    const rows = this.ctx.storage.sql
      .exec<{
        slug: string;
        createdAt: string;
      }>("SELECT * FROM shows WHERE slug > ? ORDER BY slug LIMIT 51", after)
      .toArray();

    const items = rows.slice(0, 50);

    return {
      items,
      next: rows.length > 50 ? (items.at(-1)?.slug ?? null) : null,
      total: this.ctx.storage.sql
        .exec<{
          n: number;
        }>("SELECT COUNT(*) AS n FROM shows")
        .one().n,
    };
  }
}
