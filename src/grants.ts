import { Schema } from "effect";
import { createHash, createHmac, randomBytes } from "node:crypto";
import {
  fail,
  createdShowReleaseCapabilities,
  defaultAgentCapabilities,
  Grant,
  reviewedCapabilities,
} from "@podstead/contracts";
import type { Actor, AgentMode, Input } from "@podstead/contracts";
import { fingerprint, allowed } from "@podstead/core";
import { CollaboratorStore } from "./collaborators";

export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export type GrantLifecycle =
  | { status: "active"; grant: Grant }
  | { status: "expired"; grant: Grant }
  | { status: "revoked"; grant: Grant };

export function grantLifecycle(grant: Grant, now = Date.now()): GrantLifecycle {
  if (grant.revokedAt) {
    return { status: "revoked", grant };
  }

  return {
    status: grant.expiresAt && Date.parse(grant.expiresAt) <= now ? "expired" : "active",
    grant,
  };
}

export function transitionGrant(
  state: GrantLifecycle,
  event: { type: "issue" } | { type: "revoke"; at: string },
): GrantLifecycle {
  if (event.type === "issue") {
    if (state.status !== "active") {
      throw fail("Forbidden", `This credential was ${state.status}.`);
    }

    return state;
  }

  return state.status === "revoked"
    ? state
    : { status: "revoked", grant: { ...state.grant, revokedAt: event.at } };
}

export class GrantStore {
  readonly collaborators;
  constructor(readonly sql: SqlStorage) {
    sql.exec(`CREATE TABLE IF NOT EXISTS agent_grants (
        id TEXT PRIMARY KEY,
        principal TEXT NOT NULL,
        token_hash TEXT UNIQUE,
        oauth_user TEXT,
        document TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS agent_grants_principal ON agent_grants(principal);
      CREATE INDEX IF NOT EXISTS agent_grants_oauth_user ON agent_grants(oauth_user) WHERE oauth_user IS NOT NULL;
      CREATE TABLE IF NOT EXISTS installation_secrets (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS installation_receipts (key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, document TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS installation_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
    this.collaborators = new CollaboratorStore(sql);
  }
  private secret() {
    this.sql.exec(
      "INSERT OR IGNORE INTO installation_secrets VALUES (1, ?)",
      randomBytes(32).toString("hex"),
    );

    return this.sql
      .exec<{ value: string }>("SELECT value FROM installation_secrets WHERE id=1")
      .one().value;
  }
  private token(id: string) {
    return `podstead_${id}.${createHmac("sha256", this.secret()).update(id).digest("base64url")}`;
  }
  private decode(document: string) {
    return Schema.decodeUnknownSync(Grant)(JSON.parse(document));
  }
  get(id: string): Grant | null {
    const row = this.sql
      .exec<{ document: string }>("SELECT document FROM agent_grants WHERE id=?", id)
      .toArray()[0];

    return row ? this.decode(row.document) : null;
  }
  oauthUser(id: string): string | null {
    return (
      this.sql
        .exec<{ oauth_user: string | null }>("SELECT oauth_user FROM agent_grants WHERE id=?", id)
        .toArray()[0]?.oauth_user ?? null
    );
  }
  oauthGrantsForCollaborator(collaboratorId: string) {
    return this.sql
      .exec<{ id: string; oauth_user: string }>(
        "SELECT id, oauth_user FROM agent_grants WHERE oauth_user IS NOT NULL AND json_extract(document, '$.collaboratorId')=?",
        collaboratorId,
      )
      .toArray();
  }
  revokeCollaboratorGrants(collaboratorId: string, revokedAt: string) {
    const rows = this.sql
      .exec<{ id: string; document: string }>(
        "SELECT id, document FROM agent_grants WHERE json_extract(document, '$.collaboratorId')=? AND json_extract(document, '$.revokedAt') IS NULL",
        collaboratorId,
      )
      .toArray();

    for (const row of rows) {
      const { grant: revoked } = transitionGrant(grantLifecycle(this.decode(row.document)), {
        type: "revoke",
        at: revokedAt,
      });

      this.sql.exec(
        "UPDATE agent_grants SET document=? WHERE id=?",
        JSON.stringify(revoked),
        row.id,
      );
    }
  }
  list() {
    return this.sql
      .exec<{ document: string }>("SELECT document FROM agent_grants ORDER BY id")
      .toArray()
      .map((r) => this.decode(r.document));
  }
  actor(token: string): Actor | null {
    const row = this.sql
      .exec<{ document: string }>(
        "SELECT document FROM agent_grants WHERE token_hash=?",
        tokenHash(token),
      )
      .toArray()[0];

    if (!row) {
      return null;
    }

    const grant = this.decode(row.document);

    if (grantLifecycle(grant).status !== "active") {
      return null;
    }

    return this.principal(grant.principal);
  }
  principal(id: string): Actor | null {
    const member = this.collaborators.principal(id);

    if (member) {
      return member;
    }

    const grants = this.sql
      .exec<{ document: string }>(
        "SELECT document FROM agent_grants WHERE principal=? ORDER BY id",
        id,
      )
      .toArray()
      .map((r) => this.decode(r.document));

    const root = grants.find((g) => g.id === id);

    if (!root || grantLifecycle(root).status !== "active") {
      return null;
    }

    const parent = root.collaboratorId ? this.collaborators.principal(root.collaboratorId) : null;

    if (root.collaboratorId && !parent) {
      return null;
    }

    const now = Date.now();
    const active = grants.filter((g) => grantLifecycle(g, now).status === "active");

    const delegated = parent
      ? active.map((g) => {
          const shows = g.shows.filter((slug) => allowed(parent, "podcasts:read", slug, now));

          return {
            ...g,
            allShows: false,
            shows,
            capabilities: g.capabilities.filter((capability) =>
              shows.length > 0
                ? shows.every((slug) => allowed(parent, capability, slug, now))
                : allowed(parent, capability, undefined, now),
            ),
          };
        })
      : active;

    return {
      id,
      kind: "agent",
      source: "api",
      grants: delegated,
    };
  }
  grantCreatedShow(principal: string, slug: string) {
    const actor = this.principal(principal);

    const root = actor?.grants.find((g) => g.id === principal);

    if (!root) {
      throw fail("Forbidden", "Creating credential was revoked.");
    }

    const id = crypto.randomUUID();

    const grant: Grant = {
      id,
      principal,
      shows: [slug],
      capabilities: [
        ...defaultAgentCapabilities,
        ...createdShowReleaseCapabilities.filter((c) => root.capabilities.includes(c)),
      ],
      expiresAt: root.expiresAt,
      revokedAt: null,
    };

    this.sql.exec(
      "INSERT INTO agent_grants (id, principal, token_hash, oauth_user, document) VALUES (?, ?, NULL, NULL, ?)",
      id,
      principal,
      JSON.stringify(grant),
    );
  }
  private receipt(
    actor: string,
    op: "create_grant" | "revoke_grant" | "update_access",
    key: string,
    input: Input<"create_grant" | "revoke_grant" | "update_access">,
    apply: () => Grant,
  ): Grant {
    const receiptKey = fingerprint([actor, op, key]);
    const hash = fingerprint(input);

    const previous = this.sql
      .exec<{ fingerprint: string; document: string }>(
        "SELECT fingerprint, document FROM installation_receipts WHERE key=?",
        receiptKey,
      )
      .toArray()[0];

    if (previous) {
      if (previous.fingerprint !== hash) {
        throw fail("Conflict", "Idempotency key reused with different input.");
      }

      return this.decode(previous.document);
    }

    const value = apply();
    this.sql.exec(
      "INSERT INTO installation_receipts VALUES (?, ?, ?)",
      receiptKey,
      hash,
      JSON.stringify(value),
    );

    return value;
  }
  private validateCreate(input: Input<"create_grant">) {
    if (!input.capabilities.length) {
      throw fail("Validation", "Choose at least one capability.");
    }

    if (!input.shows.length && !input.allShows && !input.capabilities.includes("podcasts:create")) {
      throw fail("Validation", "Choose at least one show or explicitly grant podcast creation.");
    }

    if (input.capabilities.includes("grants:manage")) {
      throw fail("Forbidden", "Agents cannot manage their own grants.");
    }

    if (input.expiresAt && Date.parse(input.expiresAt) <= Date.now()) {
      throw fail("Validation", "Grant expiry must be in the future.");
    }
  }
  private persistGrant(
    input: Input<"create_grant">,
    actor: string,
    options: { bearer: boolean; oauthUser: string | null; collaboratorId?: string },
  ) {
    return this.receipt(actor, "create_grant", input.idempotencyKey, input, () => {
      this.validateCreate(input);
      const id = crypto.randomUUID();

      let grant: Grant = {
        id,
        principal: id,
        shows: [...new Set(input.shows)],
        capabilities: [...new Set(input.capabilities)],
        expiresAt: input.expiresAt,
        revokedAt: null,
      };

      if (options.collaboratorId) {
        grant = { ...grant, collaboratorId: options.collaboratorId };
      }

      if (input.allShows) {
        grant = { ...grant, allShows: true };
      }

      this.sql.exec(
        "INSERT INTO agent_grants (id, principal, token_hash, oauth_user, document) VALUES (?, ?, ?, ?, ?)",
        id,
        id,
        options.bearer ? tokenHash(this.token(id)) : null,
        options.oauthUser,
        JSON.stringify(grant),
      );

      return grant;
    });
  }
  create(input: Input<"create_grant">, actor: string, collaboratorId?: string) {
    const grant = this.persistGrant(input, actor, {
      bearer: true,
      oauthUser: null,
      collaboratorId,
    });

    const current = this.get(grant.id);

    if (!current) {
      throw fail("Forbidden", "This credential was revoked.");
    }

    const issued = transitionGrant(grantLifecycle(current), { type: "issue" });

    return { grant: issued.grant, token: this.token(grant.id) };
  }
  createConnection(
    input: Input<"create_grant">,
    actor: string,
    oauthUser: string,
    collaboratorId?: string,
  ) {
    const grant = this.persistGrant(input, actor, {
      bearer: false,
      oauthUser,
      collaboratorId,
    });

    const current = this.get(grant.id);

    if (!current) {
      throw fail("Forbidden", "This credential was revoked.");
    }

    const issued = transitionGrant(grantLifecycle(current), { type: "issue" });

    return { grant: issued.grant };
  }
  revoke(input: Input<"revoke_grant">, actor: string) {
    return this.receipt(actor, "revoke_grant", input.idempotencyKey, input, () => {
      const grant = this.get(input.id);

      if (!grant) {
        throw fail("NotFound", "Grant not found.");
      }

      const { grant: revoked } = transitionGrant(grantLifecycle(grant), {
        type: "revoke",
        at: new Date().toISOString(),
      });

      this.sql.exec(
        "UPDATE agent_grants SET document=? WHERE id=?",
        JSON.stringify(revoked),
        grant.id,
      );

      return revoked;
    });
  }
  agentMode(fallback: AgentMode): AgentMode {
    const row = this.sql
      .exec<{ value: string }>("SELECT value FROM installation_settings WHERE key='agent_mode'")
      .toArray()[0];

    return row?.value === "agent" || row?.value === "review" ? row.value : fallback;
  }
  setAgentMode(mode: AgentMode) {
    this.sql.exec(
      "INSERT INTO installation_settings VALUES ('agent_mode', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      mode,
    );

    return { mode };
  }
  updateAccess(input: Input<"update_access">, principal: string, mode: AgentMode) {
    return this.receipt(principal, "update_access", input.idempotencyKey, input, () => {
      const root = this.get(principal);

      if (!root || grantLifecycle(root).status !== "active") {
        throw fail("Forbidden", "This credential was revoked.");
      }

      if (root.collaboratorId) {
        throw fail(
          "Forbidden",
          "This agent acts for a collaborator, so its access follows theirs. Nothing changed. Ask the owner to change the collaborator's access.",
        );
      }

      const next: Grant = {
        ...root,
        capabilities: [...new Set(input.capabilities ?? root.capabilities)],
        shows: [...new Set(input.shows ?? root.shows)],
        allShows: input.allShows ?? root.allShows ?? false,
      };

      validateAccess(next);

      if (mode === "review") {
        refuseUnreviewed(root, next);
      }

      this.sql.exec("UPDATE agent_grants SET document=? WHERE id=?", JSON.stringify(next), root.id);

      return next;
    });
  }
}

function validateAccess(grant: Grant) {
  if (grant.capabilities.includes("grants:manage")) {
    throw fail(
      "Forbidden",
      "Agents can't hold grants:manage, which mints credentials for others. Nothing changed. Ask your person to run `podstead grant create` if another credential is needed.",
    );
  }

  if (!grant.capabilities.length) {
    throw fail("Validation", "Keep at least one capability.");
  }

  if (!grant.allShows && !grant.shows.length && !grant.capabilities.includes("podcasts:create")) {
    throw fail("Validation", "Keep at least one show, allShows, or podcasts:create.");
  }
}

const covers = (grant: Grant, slug: string) =>
  grant.allShows === true || grant.shows.includes(slug);

function refuseUnreviewed(before: Grant, after: Grant) {
  const widened =
    (after.allShows === true && before.allShows !== true) ||
    after.shows.some((slug) => !covers(before, slug));

  const added = reviewedCapabilities.filter(
    (c) => after.capabilities.includes(c) && (widened || !before.capabilities.includes(c)),
  );

  if (added.length) {
    throw fail(
      "Forbidden",
      `This installation is in review mode, so a person approves ${added.join(", ")}. Nothing changed. Drop those from the request to apply the rest, or ask your person to run \`podstead access mode agent\` to give agents full access.`,
    );
  }
}
