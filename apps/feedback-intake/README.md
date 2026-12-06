# Podstead feedback intake

A small private Worker that receives agent feedback reports from Podstead studios whose owners set `feedbackMode` to `on`. Each report is checked against `FeedbackReport` from `@podstead/contracts`, redacted again with the same rules the studio uses, and stored in the private R2 bucket `podstead-feedback-reports` at `reports/<date>/<installation>/<id>.json`. Nothing is posted anywhere public.

It accepts only `POST /v1/reports` with a body up to 16 KB. It answers 202 for a new report and 409 for a report it already holds, and has no read endpoint.

## Deploy

```sh
pnpm --filter @podstead/feedback-intake run deploy
```

The deploy attaches the custom domain `feedback.podstead.wking.dev` and turns off the `workers.dev` and preview URLs, so the intake is reachable only there. Studios use that address by default (`defaultFeedbackIntake` in `src/feedback.ts`). A studio can point elsewhere with `feedbackIntakeUrl` in its installation file.

## Read reports

Browse the bucket in the Cloudflare dashboard, or download objects with `cf r2`.
