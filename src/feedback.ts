import { integrationError } from "./errors";
import { Effect, Schema } from "effect";
import { fingerprint } from "@podstead/core";
import { fail, FeedbackReport, redactFeedbackDetails } from "@podstead/contracts";
import type { Actor, FeedbackRecord, Input, Output } from "@podstead/contracts";
import worker from "../apps/worker/package.json" with { type: "json" };

const day = 86_400_000;

const minute = 60_000;

const maxAttempts = 6;

const deliveryDelay = 5000;

export const defaultFeedbackIntake = "https://feedback.podstead.wking.dev/v1/reports";

export function feedbackPolicy(env: Env) {
  return { mode: env.FEEDBACK_MODE === "on" ? "on" : "off", delivery: "podstead-intake" } as const;
}

export function feedbackIntake(env: Env) {
  return env.FEEDBACK_INTAKE_URL || defaultFeedbackIntake;
}

type Row = {
  id: string;
  document: string;
  status: FeedbackRecord["status"];
  attempts: number;
};

const record = (row: Row): FeedbackRecord => ({
  report: Schema.decodeUnknownSync(FeedbackReport)(JSON.parse(row.document)),
  status: row.status,
});

const retryDelay = (attempts: number) => Math.min(day, minute * 2 ** attempts);

export class FeedbackStore {
  private sql: SqlStorage;
  constructor(private storage: DurableObjectStorage) {
    this.sql = storage.sql;
    this.sql.exec(`
      DROP TABLE IF EXISTS feedback_contexts;
      DROP TABLE IF EXISTS feedback_drafts;
      CREATE TABLE IF NOT EXISTS feedback_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS feedback_reports (
        id TEXT PRIMARY KEY, actor TEXT NOT NULL, receipt TEXT UNIQUE NOT NULL,
        inputFingerprint TEXT NOT NULL, document TEXT NOT NULL, status TEXT NOT NULL,
        attempts INTEGER NOT NULL, nextAttempt INTEGER NOT NULL, created INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS feedback_report_due ON feedback_reports(status, nextAttempt);
    `);
  }
  private installation() {
    const saved = this.sql
      .exec<{ value: string }>("SELECT value FROM feedback_settings WHERE key='installation'")
      .toArray()[0];

    if (saved) {
      return saved.value;
    }

    const id = crypto.randomUUID();
    this.sql.exec("INSERT INTO feedback_settings VALUES ('installation', ?)", id);

    return id;
  }
  private count(where: string, ...values: Array<string | number>) {
    return this.sql
      .exec<{ n: number }>(`SELECT COUNT(*) AS n FROM feedback_reports ${where}`, ...values)
      .one().n;
  }
  prune() {
    this.sql.exec(
      "DELETE FROM feedback_reports WHERE status != 'queued' AND created < ?",
      Date.now() - 30 * day,
    );
  }
  send(
    input: Input<"send_feedback">,
    actor: Actor,
    env: Env,
    terms: ReadonlyArray<string>,
  ): Output<"send_feedback"> {
    if (feedbackPolicy(env).mode === "off") {
      throw fail("Precondition", "Agent feedback is off. Nothing was collected.");
    }

    this.prune();
    const receipt = fingerprint([actor.id, input.idempotencyKey]);

    const prior = this.sql
      .exec<Row & { inputFingerprint: string }>(
        "SELECT id, document, status, attempts, inputFingerprint FROM feedback_reports WHERE receipt=?",
        receipt,
      )
      .toArray()[0];

    if (prior) {
      if (prior.inputFingerprint !== fingerprint(input)) {
        throw fail("Conflict", "Idempotency key reused with different feedback.");
      }

      const saved = record(prior);

      return { id: saved.report.id, status: saved.status, redactions: saved.report.redactions };
    }

    const now = Date.now();

    if (
      this.count("") >= 1000 ||
      this.count("WHERE created >= ?", now - day) >= 100 ||
      this.count("WHERE actor=? AND created >= ?", actor.id, now - day) >= 20
    ) {
      throw fail(
        "Precondition",
        "Feedback limit reached. Continue the user's task without sending more reports.",
      );
    }

    const { details, redactions } = redactFeedbackDetails(input.details, [
      ...terms,
      actor.id,
      env.OWNER_EMAIL,
    ]);

    const report: FeedbackReport = {
      version: 2,
      id: crypto.randomUUID(),
      installation: this.installation(),
      createdAt: new Date(now).toISOString(),
      podsteadVersion: worker.version,
      redactions,
      details,
    };

    this.sql.exec(
      "INSERT INTO feedback_reports VALUES (?, ?, ?, ?, ?, 'queued', 0, ?, ?)",
      report.id,
      actor.id,
      receipt,
      fingerprint(input),
      JSON.stringify(report),
      now,
      now,
    );

    return { id: report.id, status: "queued", redactions };
  }
  scheduleDelivery() {
    return Effect.gen({ self: this }, function* () {
      const alarm = yield* Effect.tryPromise({
        try: () => this.storage.getAlarm(),
        catch: integrationError,
      });

      const due = Date.now() + deliveryDelay;

      if (alarm === null || alarm > due) {
        yield* Effect.tryPromise({
          try: () => this.storage.setAlarm(due),
          catch: integrationError,
        });
      }
    });
  }
  private settle(row: Row, delivered: boolean, retryAfter = 0) {
    const attempts = row.attempts + 1;

    if (delivered) {
      this.sql.exec("UPDATE feedback_reports SET status='sent' WHERE id=?", row.id);

      return;
    }

    this.sql.exec(
      "UPDATE feedback_reports SET attempts=?, nextAttempt=?, status=? WHERE id=?",
      attempts,
      Date.now() + Math.max(retryDelay(attempts), Math.min(day, retryAfter)),
      attempts >= maxAttempts ? "failed" : "queued",
      row.id,
    );
  }
  private deliver(row: Row, intake: string) {
    return Effect.tryPromise({
      try: () =>
        fetch(intake, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: row.document,
        }),
      catch: integrationError,
    }).pipe(
      Effect.map((response) => ({
        delivered: response.ok || response.status === 409,
        retryAfter: (Number(response.headers.get("Retry-After")) || 0) * 1000,
      })),
      Effect.orElseSucceed(() => ({ delivered: false, retryAfter: 0 })),
      Effect.map(({ delivered, retryAfter }) => this.settle(row, delivered, retryAfter)),
    );
  }
  alarm(env: Env) {
    return Effect.gen({ self: this }, function* () {
      this.prune();

      const due =
        feedbackPolicy(env).mode === "on"
          ? this.sql
              .exec<Row>(
                "SELECT id, document, status, attempts FROM feedback_reports WHERE status='queued' AND nextAttempt <= ? ORDER BY nextAttempt LIMIT 25",
                Date.now(),
              )
              .toArray()
          : [];

      yield* Effect.forEach(due, (row) => this.deliver(row, feedbackIntake(env)), {
        concurrency: 5,
        discard: true,
      });

      const next = this.sql
        .exec<{
          next: number | null;
        }>("SELECT MIN(nextAttempt) AS next FROM feedback_reports WHERE status='queued'")
        .one().next;

      if (next !== null && feedbackPolicy(env).mode === "on") {
        yield* Effect.tryPromise({
          try: () => this.storage.setAlarm(Math.max(next, Date.now() + 1000)),
          catch: integrationError,
        });
      }
    });
  }
  list(after: string) {
    this.prune();

    const rows = this.sql
      .exec<Row>(
        "SELECT id, document, status, attempts FROM feedback_reports WHERE id>? ORDER BY id LIMIT 51",
        after === "start" ? "" : after,
      )
      .toArray();

    return {
      items: rows.slice(0, 50).map(record),
      next: rows.length > 50 ? rows[49].id : null,
    };
  }
  remove(id: string) {
    return {
      deleted:
        this.sql.exec("DELETE FROM feedback_reports WHERE id=? RETURNING id", id).toArray().length >
        0,
    };
  }
}
