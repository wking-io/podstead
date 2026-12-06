import { Option, Schema } from "effect";
import { FeedbackReport, redactFeedbackDetails } from "../../../packages/contracts/src/index.ts";

export const maxBytes = 16_384;

const minute = 60_000;

const day = 86_400_000;

export const maxReportAge = 7 * day;

export const maxClockSkew = 10 * minute;

type ReportBucket = Pick<R2Bucket, "head" | "put">;

type Limiter = Pick<RateLimit, "limit">;

export type IntakeGuards = {
  source: Limiter;
  installation: Limiter;
  admit: (installation: string, day: string) => Promise<boolean>;
  now?: () => number;
};

const reply = (
  status: number,
  body: Record<string, string>,
  headers: Record<string, string> = {},
) => Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

const tooMany = (retryAfter: number) =>
  reply(
    429,
    { error: "Too many reports. Try again later." },
    { "Retry-After": String(Math.max(1, Math.ceil(retryAfter))) },
  );

const reportKey = (report: FeedbackReport) =>
  `reports/${report.createdAt.slice(0, 10)}/${report.installation}/${report.id}.json`;

const decodeReport = Schema.decodeUnknownOption(Schema.fromJsonString(FeedbackReport));

export function sourceKey(request: Request) {
  const worker = request.headers.get("CF-Worker");

  if (worker) {
    return `worker:${worker.toLowerCase()}`;
  }

  return `ip:${request.headers.get("CF-Connecting-IP") ?? "unknown"}`;
}

async function readCapped(body: ReadableStream, limit: number) {
  const encoder = new TextEncoder();

  const reader = body
    .pipeThrough(new TextDecoderStream("utf8", { fatal: true, ignoreBOM: false }))
    .getReader();

  let text = "";
  let size = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      return text;
    }

    size += encoder.encode(value).byteLength;

    if (size > limit) {
      await reader.cancel();

      return null;
    }

    text += value;
  }
}

function refuseRequest(request: Request) {
  if (new URL(request.url).pathname !== "/v1/reports") {
    return reply(404, { error: "Not found." });
  }

  if (request.method !== "POST") {
    return reply(405, { error: "Use POST." }, { Allow: "POST" });
  }

  const type = (request.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();

  if (type !== "application/json") {
    return reply(415, { error: "Send application/json." });
  }

  if (Number(request.headers.get("Content-Length") ?? 0) > maxBytes) {
    return reply(413, { error: "Report is too large." });
  }

  return null;
}

async function readReport(request: Request, now: number) {
  const body = request.body ? await readCapped(request.body, maxBytes).catch(() => "") : "";

  if (body === null) {
    return { refused: reply(413, { error: "Report is too large." }) };
  }

  const decoded = decodeReport(body, { onExcessProperty: "error" });

  if (Option.isNone(decoded)) {
    return { refused: reply(400, { error: "Report does not match the feedback schema." }) };
  }

  const created = Date.parse(decoded.value.createdAt);

  if (created < now - maxReportAge || created > now + maxClockSkew) {
    return { refused: reply(422, { error: "Report createdAt is outside the accepted window." }) };
  }

  return { report: decoded.value };
}

async function storeReport(
  report: FeedbackReport,
  bucket: ReportBucket,
  guards: IntakeGuards,
  now: number,
) {
  if (!(await guards.installation.limit({ key: report.installation })).success) {
    return tooMany(60);
  }

  const key = reportKey(report);

  if (await bucket.head(key)) {
    return reply(409, { id: report.id, status: "duplicate" });
  }

  const today = new Date(now).toISOString().slice(0, 10);

  if (!(await guards.admit(report.installation, today))) {
    return tooMany((Date.parse(`${today}T00:00:00.000Z`) + day - now) / 1000);
  }

  const { details, redactions } = redactFeedbackDetails(report.details);
  const stored = { ...report, redactions: report.redactions + redactions, details };

  await bucket.put(key, JSON.stringify(stored), {
    httpMetadata: { contentType: "application/json" },
  });

  return reply(202, { id: report.id, status: "received" });
}

export async function receiveFeedback(
  request: Request,
  bucket: ReportBucket,
  guards: IntakeGuards,
) {
  const now = (guards.now ?? Date.now)();
  const refused = refuseRequest(request);

  if (refused) {
    return refused;
  }

  if (!(await guards.source.limit({ key: sourceKey(request) })).success) {
    return tooMany(60);
  }

  const read = await readReport(request, now);

  return read.refused ?? storeReport(read.report, bucket, guards, now);
}
