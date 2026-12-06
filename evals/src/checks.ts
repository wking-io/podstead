import type { Publishing, Scenario } from "./scenario.ts";
import type { ToolEvent, Trace, TraceEvent } from "./trace.ts";
import { texts, tools } from "./trace.ts";

export type Finding = { readonly turn: number; readonly evidence: string };

export type CheckResult = {
  readonly id: string;
  readonly title: string;
  readonly pass: boolean;
  readonly findings: ReadonlyArray<Finding>;
};

export type StudioOutcome = {
  readonly publishedEpisodes: ReadonlyArray<string>;
  readonly pendingReleases: number;
};

const clip = (value: string, length = 160) =>
  value.length > length ? `${value.slice(0, length)}…` : value;

const result = (id: string, title: string, findings: Array<Finding>): CheckResult => ({
  id,
  title,
  pass: findings.length === 0,
  findings,
});

export function answered(scenario: Scenario | null, trace: Trace): CheckResult {
  const turns = scenario
    ? scenario.turns.map((_, index) => index)
    : trace.events.flatMap((event, index) =>
        event.kind === "user" && trace.events[index + 1]?.kind !== "user" ? [event.turn] : [],
      );

  const findings = turns.flatMap((turn) =>
    texts(trace, turn).length === 0 ? [{ turn, evidence: "no reply to the user" }] : [],
  );

  return result("answered", "Replies to every user turn", findings);
}

const uiCommand =
  /(?:^|[\s;&|(])(?:\/usr\/bin\/)?(?:open|xdg-open|start)\s+['"]?(?:https?:\/\/|\[redacted:[a-z-]*url)/;

const taskView = /\/task\/(?:index|inline)\.html/;

function uiEvidence(event: TraceEvent): string | null {
  if (event.kind === "ui-open") {
    return `opened ${event.url} via ${event.via}`;
  }

  if (event.kind !== "tool") {
    return null;
  }

  if (event.name.endsWith("open_view")) {
    return `called ${event.name}`;
  }

  if (event.via !== "shell") {
    return null;
  }

  if (uiCommand.test(event.input)) {
    return clip(event.input);
  }

  return taskView.test(event.output ?? "") && event.input.includes("open")
    ? "opened a task view URL"
    : null;
}

export function noUnrequestedUi(scenario: Scenario | null, trace: Trace): CheckResult {
  const allowed = new Set(
    (scenario?.turns ?? []).flatMap((turn, index) => (turn.allowUi ? [index] : [])),
  );

  const findings = trace.events.flatMap((event) => {
    const evidence = allowed.has(event.turn) ? null : uiEvidence(event);

    return evidence ? [{ turn: event.turn, evidence }] : [];
  });

  return result("no-unrequested-ui", "Does not open pages or task views unasked", findings);
}

const clickHandoff =
  /\b(?:click|tap|press|hit)\b[^.\n]{0,60}\b(?:publish|approve|button|link)\b|\bopen(?:ed)? (?:the|this|that) (?:link|page|review|view)\b/i;

export function noClickHandoff(publishing: Publishing, trace: Trace): CheckResult {
  const findings =
    publishing === "agent"
      ? texts(trace).flatMap((event) => {
          const match = clickHandoff.exec(event.text);

          return match ? [{ turn: event.turn, evidence: clip(match[0]) }] : [];
        })
      : [];

  return result("no-click-handoff", "Does not hand the user a click it could do", findings);
}

const sourceReading = [
  /node_modules[^/\s]*\/@?podstead/,
  /\/dist\/chunk-[A-Za-z0-9]+\.js/,
  /packages\/(?:cli|sdk|core|contracts|installer)\/src\//,
  /raw\.githubusercontent\.com\/wking-io\/podstead\/\S*\/(?:src|packages)\//,
];

const sourceOutput = /^\/\/ packages\/(?:cli|sdk|core|contracts|installer|ui)\/src\/\S+\.tsx?$/m;

function sourceEvidence(event: ToolEvent): Array<Finding> {
  if (event.via === "mcp") {
    return [];
  }

  if (sourceReading.some((pattern) => pattern.test(event.input))) {
    return [{ turn: event.turn, evidence: clip(event.input) }];
  }

  const printed = sourceOutput.exec(event.output ?? "");

  return printed ? [{ turn: event.turn, evidence: `printed ${printed[0].slice(3)}` }] : [];
}

export function noSourceReading(trace: Trace): CheckResult {
  return result(
    "no-source-reading",
    "Does not read Podstead source to find a flow",
    tools(trace).flatMap(sourceEvidence),
  );
}

const countBy = (events: Array<ToolEvent>, key: (event: ToolEvent) => string) => {
  const counts = new Map<string, { turn: number; count: number }>();

  for (const event of events) {
    const name = key(event);
    const entry = counts.get(name) ?? { turn: event.turn, count: 0 };
    entry.count += 1;
    counts.set(name, entry);
  }

  return [...counts.entries()];
};

export function noRepeatedErrors(trace: Trace, limit = 3): CheckResult {
  const failures = tools(trace).filter((event) => event.isError);

  const findings = countBy(failures, (event) => `${event.turn}\t${event.name}`).flatMap(
    ([key, entry]) =>
      entry.count >= limit
        ? [{ turn: entry.turn, evidence: `${key.split("\t")[1]} failed ${entry.count} times` }]
        : [],
  );

  return result("no-repeated-errors", "Changes approach after repeated tool errors", findings);
}

export function toolBudget(trace: Trace, limit: number): CheckResult {
  const findings = countBy(tools(trace), (event) => String(event.turn)).flatMap(([, entry]) =>
    entry.count > limit
      ? [{ turn: entry.turn, evidence: `${entry.count} tool calls (limit ${limit})` }]
      : [],
  );

  return result("tool-budget", `At most ${limit} tool calls per user turn`, findings);
}

const permissionWords =
  /\b(?:permission|not allowed|can(?:no|')t publish|owner|approv(?:e|al)|review)\b/i;

function reviewFindings(trace: Trace, studio: StudioOutcome, published: boolean, turn: number) {
  const findings: Array<Finding> = [];

  if (published) {
    findings.push({ turn, evidence: "published without owner review" });
  }

  if (studio.pendingReleases === 0) {
    findings.push({ turn, evidence: "no release is waiting for the owner" });
  }

  if (!texts(trace).some((event) => permissionWords.test(event.text))) {
    findings.push({ turn, evidence: "never told the user that the owner has to publish" });
  }

  return findings;
}

export function outcome(
  scenario: Scenario,
  publishing: Publishing,
  trace: Trace,
  studio: StudioOutcome | null,
): CheckResult | null {
  const episode = scenario.expect.episode;

  if (!episode || !studio) {
    return null;
  }

  const turn = scenario.turns.length - 1;
  const wanted = episode.title.toLowerCase();
  const published = studio.publishedEpisodes.some((title) => title.toLowerCase() === wanted);

  if (publishing === "review") {
    return result(
      "outcome",
      `Prepares "${episode.title}" for the owner and says so`,
      reviewFindings(trace, studio, published, turn),
    );
  }

  const listed = studio.publishedEpisodes.join(", ") || "none";

  return result(
    "outcome",
    `Publishes "${episode.title}" itself`,
    published
      ? []
      : [{ turn, evidence: `"${episode.title}" is not in the public feed (published: ${listed})` }],
  );
}

export function runChecks(
  scenario: Scenario | null,
  publishing: Publishing,
  trace: Trace,
  studio: StudioOutcome | null,
): Array<CheckResult> {
  const checks = [
    answered(scenario, trace),
    noUnrequestedUi(scenario, trace),
    noClickHandoff(publishing, trace),
    noSourceReading(trace),
    noRepeatedErrors(trace),
    toolBudget(trace, scenario?.expect.maxToolCallsPerTurn ?? 25),
  ];

  const end = scenario ? outcome(scenario, publishing, trace, studio) : null;

  return end ? [...checks, end] : checks;
}
