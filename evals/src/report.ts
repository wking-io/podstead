import { Schema } from "effect";
import type { CheckResult } from "./checks.ts";

const Finding = Schema.Struct({ turn: Schema.Number, evidence: Schema.String });

export const ReportSchema = Schema.Struct({
  scenario: Schema.String,
  agent: Schema.String,
  publishing: Schema.String,
  checks: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      pass: Schema.Boolean,
      findings: Schema.Array(Finding),
    }),
  ),
  baseline: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});

export type Report = {
  readonly scenario: string;
  readonly agent: string;
  readonly publishing: string;
  readonly checks: ReadonlyArray<CheckResult>;
  readonly baseline?: Readonly<Record<string, string>>;
};

const cell = (value: string) => value.replaceAll("|", String.raw`\|`);

export function markdown(report: Report) {
  const passed = report.checks.filter((check) => check.pass).length;

  const rows = report.checks.map((check) => {
    const evidence = check.findings
      .slice(0, 3)
      .map((finding) => `turn ${finding.turn + 1}: ${finding.evidence}`)
      .join("<br>");

    const before = report.baseline?.[check.id] ?? "";

    return `| ${check.title} | ${check.pass ? "pass" : "**fail**"} | ${cell(before)} | ${cell(evidence)} |`;
  });

  return [
    `## ${report.scenario} · ${report.agent} · publishing: ${report.publishing}`,
    "",
    `${passed} of ${report.checks.length} checks passed.`,
    "",
    "| Check | Result | Original session | Evidence |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}
