# UI feedback through GitHub

Podstead prepares a small GitHub issue draft. The user's agent submits it through its own authorized GitHub connection, or offers a link to review and submit in GitHub. Podstead never receives GitHub credentials, creates issues itself, or accepts reports through a public feedback inbox.

The MCP cannot read conversations or call another MCP server's tools. It supplies a typed draft and instructions for the host agent's next step. Automatic submission depends on the host following those instructions, having GitHub access, and having explicit user consent.

## Setup

Choose a GitHub repository with Issues enabled. Use a public repository if outside users should submit without individual invitations; all reports there are public. A private repository requires access for each reporter. [GitHub issue permissions](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-an-issue).

Configure the destination in the installation JSON:

```json
{
  "feedbackMode": "review",
  "feedbackRepository": "wking-io/podstead"
}
```

Use the existing build, plan and deployment commands. For local `cf dev` development, the equivalent variables are `FEEDBACK_MODE` and `FEEDBACK_REPOSITORY`. There are no sender keys or feedback secrets to provision. Each user authenticates GitHub in their host agent or browser. Podstead does not use your maintainer account to submit other people's reports.

Reporting defaults to **off**. With no repository configured, review mode can prepare a local draft but returns no submission links; automatic mode refuses preparation. The agent must not guess a repository. A GitHub account is required to submit an issue. Users without one can keep the draft, but it has not reached the maintainer.

## Consent

- **Off:** no new feedback contexts or drafts are collected.
- **Review:** the host shows the exact issue text and destination and obtains the user's approval before submitting.
- **Automatic:** the host may submit only with that user's explicit standing opt-in for the destination repository. The installation owner's setting alone is not consent from other users. Without that opt-in, fall back to review.

Respect chat opt-outs immediately. Reports prepared in review mode remain subject to review after the owner enables automatic mode. Changing the destination disables submission links on old drafts; prepare a new draft for the new repository. Turning reporting off retains local drafts for inspection, but suppresses their submission links.

## Agent workflow

1. Help with the UI problem first. Read `feedback_policy`; do nothing if it is off or the user opted out.
2. Use the feedback context returned by `open_view`. It binds the draft to the caller, its show permissions, view, recipe and design version.
3. Call `prepare_ui_feedback` with a minimal paraphrase and a stable idempotency key. Label inferred feedback and use `unknown` for facts not known. Never infer emotion or report merely because the user is brief.

```json
{
  "contextId": "CONTEXT-FROM-OPEN-VIEW",
  "idempotencyKey": "copy-issue-1",
  "details": {
    "category": "copy",
    "evidence": "explicit",
    "summary": "The introduction repeated the task already explained in chat.",
    "change": "Removed the introduction.",
    "outcome": "resolved",
    "viewport": "phone",
    "host": "inline"
  }
}
```

The result has `status: "prepared"`, `submissionAllowed`, an approval requirement, and a `github` object containing the repository, title, body, issue URL, duplicate-search URL and stable report marker. **Prepared never means submitted.**

After the required consent, the host searches for an existing issue and uses its GitHub connection to create one with the returned repository, title and body. Submit under the user's identity. If the response is uncertain, inspect recent issues for the marker before retrying; GitHub search indexing can lag, and draft idempotency cannot guarantee exactly-once GitHub creation.

Without GitHub tools, offer `github.issueUrl`. It opens a prefilled editor, not a submitted issue. Very long encoded URLs return an ordinary issue-editor link with `prefilled: false`; use the returned title/body through the host tool or paste them into the editor. Repositories requiring an issue form may also need that manual fallback. GitHub documents [prefilled issue links](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-an-issue#creating-an-issue-from-a-url-query).

Only tell the user feedback was sent after GitHub returns a confirmed issue URL or the user confirms browser submission. Never retry in a loop or interrupt the original task to collect feedback.

## Local drafts and data

Drafts are stored on the user's Podstead installation, not in a maintainer inbox. The owner can inspect them with `list_ui_feedback` and `{}`; pass its `next` cursor as `after` for another page. `delete_ui_feedback` takes `{ "id": "REPORT-ID" }` and deletes only that local draft, never a GitHub issue. Ordinary agents cannot read all local drafts.

Issue text contains the UI problem, optional correction, view/recipe, package/design versions, evidence, outcome, coarse viewport and host type, plus a random report marker. It excludes internal context IDs, account identity, podcast slugs, transcripts, field values and screenshots. Treat the destination as public when preparing text.

Strict schemas reject extra fields. Common links, contact details, mentions and credential patterns are rejected before storage. Markdown is escaped to prevent prose from becoming active HTML or formatting. These checks cannot recognize every private name or value; the host must minimize free text and follow the user's sharing consent.

Contexts expire after seven days and drafts after 30 days, with daily cleanup. Each installation retains at most 1,000 drafts, accepts at most 100 per day and 20 per principal per day. Identical retries do not consume quota. Cloudflare recovery retention can outlive application deletion. GitHub issues follow the repository's own retention and moderation practices.

## Upgrading from the receiver pilot

Remove `feedbackReceiver`, `feedbackUrl`, `FEEDBACK_RECEIVER`, `FEEDBACK_URL`, and any `FEEDBACK_TOKEN` / `PODSTEAD_FEEDBACK_TOKEN` secret configuration. Replace the URL with `feedbackRepository`. The installer rejects obsolete configuration fields rather than silently continuing collection.

The deployment removes the ingestion Access bypass. `/api/feedback/*` returns 404 if it reaches the Worker, including with old credentials or flags. Sender-key management, `report_ui_feedback` and `send_ui_feedback` are removed. Reconnect MCP clients to refresh their tool lists. Old pilot reports are never sent or converted into GitHub drafts; their original 30-day cleanup continues. Existing sender credentials have no usable endpoint.

The test suite verifies the retired route, preparation without network access, consent modes, privacy boundaries, destination changes, retry markers, URL fallback and retention. No GitHub issues are created by tests.
