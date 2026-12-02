import { integrationError } from "./errors";
import { Effect, Option, Schema } from "effect";
import { authorize, fingerprint } from "@podstead/core";
import { fail, GitHubRepository, feedbackInstructions, FeedbackPayload } from "@podstead/contracts";
import type { Actor, FeedbackDraft, Input } from "@podstead/contracts";
import { registry } from "../packages/ui/src/registry";

const day = 86_400_000;

export function feedbackPolicy(env: Env) {
  const mode =
    env.FEEDBACK_MODE === "review" || env.FEEDBACK_MODE === "automatic" ? env.FEEDBACK_MODE : "off";

  const repository = Option.getOrNull(
    Schema.decodeUnknownOption(GitHubRepository)(env.FEEDBACK_REPOSITORY),
  );

  return { mode, repository, configured: repository !== null, delivery: "host-github" } as const;
}

export function validateFeedbackPrivacy(report: FeedbackPayload) {
  const content = `${report.details.summary}\n${report.details.change ?? ""}`;

  if (
    /(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|@[a-z\d][a-z\d-]*|\bBearer\s+|\b(?:gh[pousr]_|github_pat_|sk-|r2c_|r2f_)[\w.-]+|\beyJ[\w-]+\.[\w-]+\.|-----BEGIN|\b(?:password|api[_ -]?key|token|secret)\s*[:=]\s*\S+)/i.test(
      content,
    )
  ) {
    throw fail(
      "Validation",
      "Remove links, contact details, mentions and credentials. Describe only the UI problem.",
    );
  }
}

const FeedbackContext = Schema.Struct({
  actor: Schema.String,
  slug: Schema.String,
  ui: FeedbackPayload.fields.ui,
});

type Row = {
  id: string;
  actor: string;
  slug: string;
  inputFingerprint: string;
  document: string;
  repository: string | null;
  mode: string;
};

const prose = (value: string) =>
  value
    .replaceAll(/\s+/g, " ")
    .trim()
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll(/([\\`*_{}[\]()#+.!|~-])/g, String.raw`\$1`);

function draft(row: Row, env: Env): FeedbackDraft {
  const report = Schema.decodeUnknownSync(FeedbackPayload)(JSON.parse(row.document));
  const policy = feedbackPolicy(env);

  const submissionAllowed =
    policy.mode !== "off" && !!row.repository && row.repository === policy.repository;

  const approval =
    row.mode === "automatic" && policy.mode === "automatic" ? "host-user-opt-in" : "review";

  const title = `[UI] ${report.ui.view}: ${report.details.category}`;
  const marker = `r2cast-ui-feedback:${report.id}`;

  const body = [
    "### Problem",
    prose(report.details.summary),
    ...(report.details.change ? ["### Change tried", prose(report.details.change)] : []),
    "### Context",
    [
      `- View: ${report.ui.view}`,
      `- Recipe: ${report.ui.recipe}`,
      `- Package: ${report.ui.packageVersion}`,
      `- Design: ${report.ui.designVersion}`,
      `- Category: ${report.details.category}`,
      `- Evidence: ${report.details.evidence}`,
      `- Outcome: ${report.details.outcome}`,
      `- Viewport: ${report.details.viewport}`,
      `- Host: ${report.details.host}`,
    ].join("\n"),
    `<!-- ${marker} -->`,
  ].join("\n\n");

  let issueUrl: string | null = null;
  let duplicateSearchUrl: string | null = null;
  let prefilled = false;

  if (submissionAllowed) {
    const base = `https://github.com/${row.repository}`;
    const url = new URL(`${base}/issues/new`);
    url.searchParams.set("title", title);
    url.searchParams.set("body", body);

    prefilled = url.href.length <= 6000;
    issueUrl = prefilled ? url.href : `${base}/issues/new`;
    duplicateSearchUrl = `${base}/issues?${new URLSearchParams({ q: `is:issue in:body "${marker}"` }).toString()}`;
  }

  return {
    report,
    status: "prepared",
    github: {
      repository: row.repository,
      title,
      body,
      issueUrl,
      duplicateSearchUrl,
      marker,
      prefilled,
    },
    approval,
    submissionAllowed,
    instructions: `${submissionAllowed ? "" : "Submission is disabled or the repository is missing/changed. Keep this draft local and prepare a new draft after the owner configures the destination. "}${feedbackInstructions}`,
  };
}

export class FeedbackStore {
  private sql: SqlStorage;
  private legacyReports: boolean;
  constructor(private storage: DurableObjectStorage) {
    this.sql = storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS feedback_contexts (id TEXT PRIMARY KEY, created INTEGER NOT NULL, document TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS feedback_drafts (
        id TEXT PRIMARY KEY, actor TEXT NOT NULL, slug TEXT NOT NULL, receipt TEXT UNIQUE NOT NULL,
        inputFingerprint TEXT NOT NULL, document TEXT NOT NULL, repository TEXT, mode TEXT NOT NULL, created INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS feedback_draft_created ON feedback_drafts(created);
    `);
    this.legacyReports =
      this.sql
        .exec("SELECT name FROM sqlite_master WHERE type='table' AND name='ui_feedback'")
        .toArray().length > 0;
  }
  prune() {
    this.sql.exec("DELETE FROM feedback_contexts WHERE created < ?", Date.now() - 7 * day);
    this.sql.exec("DELETE FROM feedback_drafts WHERE created < ?", Date.now() - 30 * day);

    if (this.legacyReports) {
      this.sql.exec("DELETE FROM ui_feedback WHERE created < ?", Date.now() - 30 * day);
    }
  }
  scheduleCleanup() {
    return Effect.gen({ self: this }, function* () {
      const alarm = yield* Effect.tryPromise({
        try: () => this.storage.getAlarm(),
        catch: integrationError,
      });

      if (!alarm) {
        yield* Effect.tryPromise({
          try: () => this.storage.setAlarm(Date.now() + day),
          catch: integrationError,
        });
      }
    });
  }
  alarm() {
    return Effect.gen({ self: this }, function* () {
      const pending = yield* Effect.try({
        try: () => {
          this.prune();

          return (
            this.sql.exec("SELECT id FROM feedback_drafts LIMIT 1").toArray().length ||
            this.sql.exec("SELECT id FROM feedback_contexts LIMIT 1").toArray().length ||
            (this.legacyReports &&
              this.sql.exec("SELECT id FROM ui_feedback LIMIT 1").toArray().length)
          );
        },
        catch: integrationError,
      });

      if (pending) {
        yield* Effect.tryPromise({
          try: () => this.storage.setAlarm(Date.now() + day),
          catch: integrationError,
        });
      }
    });
  }
  context(input: Input<"open_view">, actor: Actor, env: Env) {
    const policy = feedbackPolicy(env);

    if (policy.mode === "off") {
      return { ...policy, contextId: null };
    }

    this.prune();

    const context: typeof FeedbackContext.Type = {
      actor: actor.id,
      slug: input.slug,
      ui: {
        view: input.view,
        recipe:
          input.view === "distribution"
            ? "distribution"
            : input.view.startsWith("release")
              ? "release"
              : input.view === "episode-review" || input.view === "episode-correct"
                ? "review"
                : "edit",
        packageVersion: "0.2.0",
        designVersion: registry.design.version,
      },
    };

    const contextId = crypto.randomUUID();
    this.sql.exec(
      "INSERT INTO feedback_contexts VALUES (?, ?, ?)",
      contextId,
      Date.now(),
      JSON.stringify(context),
    );
    this.sql.exec(
      "DELETE FROM feedback_contexts WHERE id IN (SELECT id FROM feedback_contexts ORDER BY created DESC, id DESC LIMIT -1 OFFSET 2000)",
    );

    return { ...policy, contextId };
  }
  prepare(input: Input<"prepare_ui_feedback">, actor: Actor, env: Env): FeedbackDraft {
    const policy = feedbackPolicy(env);

    if (policy.mode === "off") {
      throw fail("Precondition", "UI feedback is off. Nothing was collected.");
    }

    if (policy.mode === "automatic" && !policy.configured) {
      throw fail("Precondition", "The owner must configure a GitHub feedback repository first.");
    }

    this.prune();
    const receipt = fingerprint([actor.id, input.idempotencyKey]);

    const prior = this.sql
      .exec<Row>("SELECT * FROM feedback_drafts WHERE receipt=?", receipt)
      .toArray()[0];

    if (prior) {
      if (prior.inputFingerprint !== fingerprint(input)) {
        throw fail("Conflict", "Idempotency key reused with different feedback.");
      }

      authorize(actor, "podcasts:read", prior.slug, Date.now());

      if (prior.repository !== policy.repository) {
        throw fail("Conflict", "The feedback repository changed. Prepare a new draft for review.");
      }

      return draft(prior, env);
    }

    const saved = this.sql
      .exec<{ document: string }>(
        "SELECT document FROM feedback_contexts WHERE id=?",
        input.contextId,
      )
      .toArray()[0];

    if (!saved) {
      throw fail(
        "NotFound",
        "Feedback context expired. Use a context from a recently opened view.",
      );
    }

    const context = Schema.decodeUnknownSync(FeedbackContext)(JSON.parse(saved.document));

    if (context.actor !== actor.id) {
      throw fail("Forbidden", "Feedback context belongs to another agent.");
    }

    authorize(actor, "podcasts:read", context.slug, Date.now());

    const report: FeedbackPayload = {
      version: 1,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ui: context.ui,
      details: input.details,
    };

    validateFeedbackPrivacy(report);
    const n = this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM feedback_drafts").one().n;

    const recent = this.sql
      .exec<{ n: number }>(
        "SELECT COUNT(*) AS n FROM feedback_drafts WHERE created >= ?",
        Date.now() - day,
      )
      .one().n;

    const personal = this.sql
      .exec<{ n: number }>(
        "SELECT COUNT(*) AS n FROM feedback_drafts WHERE actor=? AND created >= ?",
        actor.id,
        Date.now() - day,
      )
      .one().n;

    if (n >= 1000 || recent >= 100 || personal >= 20) {
      throw fail(
        "Precondition",
        "Feedback limit reached. Continue the user's task without preparing more reports.",
      );
    }

    const row: Row = {
      id: report.id,
      actor: actor.id,
      slug: context.slug,
      inputFingerprint: fingerprint(input),
      document: JSON.stringify(report),
      repository: policy.repository,
      mode: policy.mode,
    };

    this.sql.exec(
      "INSERT INTO feedback_drafts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      row.id,
      row.actor,
      row.slug,
      receipt,
      row.inputFingerprint,
      row.document,
      row.repository,
      row.mode,
      Date.now(),
    );

    return draft(row, env);
  }
  list(after: string, env: Env) {
    this.prune();

    const rows = this.sql
      .exec<Row>(
        "SELECT * FROM feedback_drafts WHERE id>? ORDER BY id LIMIT 51",
        after === "start" ? "" : after,
      )
      .toArray();

    return {
      items: rows.slice(0, 50).map((row) => draft(row, env)),
      next: rows.length > 50 ? rows[49].id : null,
    };
  }
  remove(id: string) {
    return {
      deleted:
        this.sql.exec("DELETE FROM feedback_drafts WHERE id=? RETURNING id", id).toArray().length >
        0,
    };
  }
}
