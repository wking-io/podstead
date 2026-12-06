# Podstead feedback intake

A small private Worker that receives agent feedback reports from Podstead studios whose owners set `feedbackMode` to `on`. Each report is checked against `FeedbackReport` from `@podstead/contracts`, redacted again with the same rules the studio uses, and stored in the private R2 bucket `podstead-feedback-reports` at `reports/<date>/<installation>/<id>.json`. Nothing is posted anywhere public.

It accepts only `POST /v1/reports` with a JSON content type and a body up to 16 KB, and stops reading a body as soon as it passes that size. It answers 202 for a new report and 409 for a report it already holds, and has no read endpoint.

## Abuse protection

- **Shape.** Extra fields, other schema versions and reports whose `createdAt` is more than 7 days old or 10 minutes ahead are refused with 400 or 422.
- **Bursts.** Two Workers rate limiters allow 30 reports a minute per source and 10 per installation. A studio's Worker is keyed by its `CF-Worker` zone, because every Worker subrequest arrives from the same Cloudflare IP; anything else is keyed by IP.
- **Daily quota.** The `IntakeQuota` Durable Object (one per UTC day, deleted a day later) stores at most 100 reports per installation and 2,000 in total. Limits live in `src/limits.ts`.
- Limited requests get 429 with `Retry-After`. Studios wait at least that long before retrying.

## Retention

Reports are kept for 30 days. The bucket lifecycle rule in `lifecycle.json` deletes anything under `reports/` older than that; R2 applies it within about a day. The `deploy` script applies the rule after each deploy, and the `retention` script applies it alone.

## Deploy

```sh
pnpm --filter @podstead/feedback-intake run deploy
```

The deploy attaches the custom domain `feedback.podstead.wking.dev` and turns off the `workers.dev` and preview URLs, so the intake is reachable only there. Studios use that address by default (`defaultFeedbackIntake` in `src/feedback.ts`). A studio can point elsewhere with `feedbackIntakeUrl` in its installation file.

## Read reports

Browse the bucket in the Cloudflare dashboard, or download objects with `cf r2`.
