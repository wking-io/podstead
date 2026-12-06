import { Option, Schema } from "effect";
import { FeedbackReport, redactFeedbackDetails } from "../../../packages/contracts/src/index.ts";

const maxBytes = 16_384;

type ReportBucket = Pick<R2Bucket, "head" | "put">;

const reply = (status: number, body: Record<string, string>) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const reportKey = (report: FeedbackReport) =>
  `reports/${report.createdAt.slice(0, 10)}/${report.installation}/${report.id}.json`;

export async function receiveFeedback(request: Request, bucket: ReportBucket) {
  const url = new URL(request.url);

  if (url.pathname !== "/v1/reports") {
    return reply(404, { error: "Not found." });
  }

  if (request.method !== "POST") {
    return reply(405, { error: "Use POST." });
  }

  const body = await request.text();

  if (new TextEncoder().encode(body).byteLength > maxBytes) {
    return reply(413, { error: "Report is too large." });
  }

  const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(FeedbackReport))(body);

  if (Option.isNone(decoded)) {
    return reply(400, { error: "Report does not match the feedback schema." });
  }

  const report = decoded.value;
  const key = reportKey(report);

  if (await bucket.head(key)) {
    return reply(409, { id: report.id, status: "duplicate" });
  }

  const { details, redactions } = redactFeedbackDetails(report.details);
  const stored = { ...report, redactions: report.redactions + redactions, details };

  await bucket.put(key, JSON.stringify(stored), {
    httpMetadata: { contentType: "application/json" },
  });

  return reply(202, { id: report.id, status: "received" });
}
