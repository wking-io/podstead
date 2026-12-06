import { Schema } from "effect";
import { Collaborator, fail } from "@podstead/contracts";
import type { Actor, Input } from "@podstead/contracts";
import { fingerprint } from "@podstead/core";

export class CollaboratorStore {
  constructor(readonly sql: SqlStorage) {
    sql.exec(`CREATE TABLE IF NOT EXISTS collaborators (id TEXT PRIMARY KEY, email TEXT NOT NULL, document TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS collaborators_active_email ON collaborators(email) WHERE json_extract(document,'$.revokedAt') IS NULL;`);
  }
  list() {
    return this.sql
      .exec<{ document: string }>("SELECT document FROM collaborators ORDER BY id")
      .toArray()
      .map((row) => Schema.decodeUnknownSync(Collaborator)(JSON.parse(row.document)));
  }
  private get(id: string) {
    const row = this.sql
      .exec<{ document: string }>("SELECT document FROM collaborators WHERE id=?", id)
      .toArray()[0];

    return row ? Schema.decodeUnknownSync(Collaborator)(JSON.parse(row.document)) : null;
  }
  private byEmail(email: string) {
    const row = this.sql
      .exec<{ document: string }>(
        "SELECT document FROM collaborators WHERE email=? AND json_extract(document,'$.revokedAt') IS NULL",
        email.toLowerCase(),
      )
      .toArray()[0];

    return row ? Schema.decodeUnknownSync(Collaborator)(JSON.parse(row.document)) : null;
  }
  email(id: string) {
    return this.get(id)?.email ?? "";
  }
  principal(id: string): Actor | null {
    const member = this.get(id);

    if (
      !member ||
      member.revokedAt ||
      (member.expiresAt && Date.parse(member.expiresAt) <= Date.now())
    ) {
      return null;
    }

    return {
      id: member.id,
      kind: "collaborator",
      source: "api",
      grants: [
        {
          id: member.id,
          principal: member.id,
          shows: member.shows,
          capabilities: member.capabilities,
          expiresAt: member.expiresAt,
          revokedAt: null,
        },
      ],
    };
  }
  session(email: string) {
    const member = this.byEmail(email);

    return member ? this.principal(member.id) : null;
  }
  private receipt(
    operation: string,
    input: Input<"add_collaborator" | "revoke_collaborator">,
    actor: string,
    apply: () => Collaborator,
  ) {
    const key = fingerprint([actor, operation, input.idempotencyKey]);
    const hash = fingerprint(input);

    const previous = this.sql
      .exec<{ fingerprint: string; document: string }>(
        "SELECT fingerprint,document FROM installation_receipts WHERE key=?",
        key,
      )
      .toArray()[0];

    if (previous) {
      if (previous.fingerprint !== hash) {
        throw fail("Conflict", "Idempotency key reused with different input.");
      }

      return Schema.decodeUnknownSync(Collaborator)(JSON.parse(previous.document));
    }

    const result = apply();
    this.sql.exec(
      "INSERT INTO installation_receipts VALUES (?, ?, ?)",
      key,
      hash,
      JSON.stringify(result),
    );

    return result;
  }
  add(input: Input<"add_collaborator">, actor: string, ownerEmail: string) {
    const result = this.receipt("add_collaborator", input, actor, () => {
      const email = input.email.toLowerCase();

      if (email === ownerEmail.toLowerCase()) {
        throw fail("Validation", "The installation owner already has access.");
      }

      if (!input.shows.length || !input.capabilities.includes("podcasts:read")) {
        throw fail("Validation", "Choose podcasts and include read access.");
      }

      if (
        input.capabilities.some((value) => value === "grants:manage" || value === "podcasts:create")
      ) {
        throw fail("Forbidden", "Collaborators can manage only the selected podcasts.");
      }

      if (input.expiresAt && Date.parse(input.expiresAt) <= Date.now()) {
        throw fail("Validation", "Access expiry must be in the future.");
      }

      if (this.byEmail(email)) {
        throw fail(
          "Conflict",
          "Revoke the existing collaborator access before replacing its permissions.",
        );
      }

      const member: Collaborator = {
        id: crypto.randomUUID(),
        email,
        shows: [...new Set(input.shows)],
        capabilities: [...new Set(input.capabilities)],
        expiresAt: input.expiresAt,
        revokedAt: null,
      };

      this.sql.exec(
        "INSERT INTO collaborators VALUES (?, ?, ?)",
        member.id,
        email,
        JSON.stringify(member),
      );

      return member;
    });

    const current = this.get(result.id);

    if (!current) {
      throw fail("Storage", "Collaborator record is missing.");
    }

    return current;
  }
  revoke(input: Input<"revoke_collaborator">, actor: string) {
    return this.receipt("revoke_collaborator", input, actor, () => {
      const member = this.get(input.id);

      if (!member) {
        throw fail("NotFound", "Collaborator not found.");
      }

      const revoked = { ...member, revokedAt: member.revokedAt ?? new Date().toISOString() };
      this.sql.exec(
        "UPDATE collaborators SET document=? WHERE id=?",
        JSON.stringify(revoked),
        member.id,
      );

      return revoked;
    });
  }
}
