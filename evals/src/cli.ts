import { Schema } from "effect";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { apiAgent } from "./agents/api.ts";
import { claudeCode } from "./agents/claude-code.ts";
import { parseAtxf } from "./atxf.ts";
import { runChecks } from "./checks.ts";
import { draftScenario } from "./draft.ts";
import { fill, redactJson } from "./redact.ts";
import { markdown } from "./report.ts";
import type { Report } from "./report.ts";
import { ReportSchema } from "./report.ts";
import { loadScenario, parsePublishing } from "./scenario.ts";
import type { Publishing, Scenario } from "./scenario.ts";
import { startStudio } from "./studio.ts";
import type { Trace } from "./trace.ts";
import { TraceSchema } from "./trace.ts";
import { createWorkspace } from "./workspace.ts";

const evalsRoot = fileURLToPath(new URL("../", import.meta.url));

const usage = `Usage:
  pnpm run eval import SESSION.jsonl --out evals/scenarios/NAME.json [--name NAME ...]
  pnpm run eval score SESSION.jsonl [--publishing agent|review]
  pnpm run eval replay [SCENARIO.json ...] [--agent claude-code|api] [--model ID]
                         [--publishing agent|review] [--out DIR]
See evals/README.md.
`;

const decodeTrace = (json: string): Trace =>
  Schema.decodeUnknownSync(Schema.fromJsonString(TraceSchema))(json);

const decodeReport = (json: string): Report =>
  Schema.decodeUnknownSync(Schema.fromJsonString(ReportSchema))(json);

const print = (text: string) => process.stdout.write(`${text}\n`);

const progress = (text: string) => process.stderr.write(`${text}\n`);

async function importCommand(args: Array<string>) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { out: { type: "string" }, name: { type: "string", multiple: true } },
  });

  const [file] = positionals;

  if (!file || !values.out) {
    throw new Error(usage);
  }

  const scenario = draftScenario(await readFile(file, "utf8"), values.out, values.name ?? []);
  await writeFile(values.out, `${JSON.stringify(scenario, null, 2)}\n`);
  print(
    `Wrote ${values.out} with ${scenario.turns.length} turns. Read every turn before committing.`,
  );

  return true;
}

async function scoreCommand(args: Array<string>) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { publishing: { type: "string", default: "review" } },
  });

  const [file] = positionals;

  if (!file) {
    throw new Error(usage);
  }

  const session = parseAtxf(await readFile(file, "utf8"));
  const publishing = parsePublishing(values.publishing);
  const checks = runChecks(null, publishing, session.trace, null);
  print(markdown({ scenario: basename(file), agent: session.trace.agent, publishing, checks }));

  return checks.every((check) => check.pass);
}

type ReplayOptions = { agent: "claude-code" | "api"; publishing: Publishing; model?: string };

async function replayOne(scenario: Scenario, options: ReplayOptions) {
  const studio = await startStudio(options.publishing);

  try {
    const workspace = await createWorkspace(scenario);
    const factory = options.agent === "api" ? apiAgent : claudeCode;
    const agent = await factory({ studio, workspace, model: options.model });
    const trace: Trace = { agent: agent.name, events: [] };
    const vars = new Map([...Object.entries(scenario.vars), ["workdir", workspace.dir]]);

    try {
      for (const [turn, step] of scenario.turns.entries()) {
        await workspace.stage(step.fixtures ?? []);
        const text = fill(step.user, vars);
        progress(
          `[${scenario.id}] turn ${turn + 1}/${scenario.turns.length}: ${text.slice(0, 80)}`,
        );
        trace.events.push({ kind: "user", turn, text }, ...(await agent.send(turn, text)));
      }
    } finally {
      await agent.close();
    }

    const checks = runChecks(scenario, options.publishing, trace, await studio.outcome());

    const report: Report = {
      scenario: scenario.id,
      agent: agent.name,
      publishing: options.publishing,
      checks,
      baseline: scenario.baseline,
    };

    return {
      report: redactJson(report, decodeReport),
      trace: redactJson(trace, decodeTrace),
    };
  } finally {
    await studio.close();
  }
}

const scenarioFiles = async (positionals: Array<string>) => {
  if (positionals.length > 0) {
    return positionals;
  }

  const dir = join(evalsRoot, "scenarios");
  const names = await readdir(dir);

  return names.filter((name) => name.endsWith(".json")).map((name) => join(dir, name));
};

async function replayCommand(args: Array<string>) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      agent: { type: "string", default: "claude-code" },
      model: { type: "string" },
      publishing: { type: "string" },
      out: { type: "string" },
    },
  });

  const agent = values.agent === "api" || values.agent === "claude-code" ? values.agent : null;

  if (agent === null) {
    throw new Error("--agent must be claude-code or api.");
  }

  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const out = resolve(values.out ?? join(evalsRoot, "results", stamp));
  await mkdir(out, { recursive: true });
  let ok = true;

  for (const file of await scenarioFiles(positionals)) {
    const scenario = await loadScenario(file);
    const publishing = parsePublishing(values.publishing ?? scenario.setup.publishing);
    const options: ReplayOptions = { agent, publishing, model: values.model };
    const { report, trace } = await replayOne(scenario, options);
    const name = join(out, `${scenario.id}.${publishing}.${agent}`);
    await writeFile(`${name}.trace.json`, `${JSON.stringify(trace, null, 2)}\n`);
    await writeFile(`${name}.report.json`, `${JSON.stringify(report, null, 2)}\n`);
    await writeFile(`${name}.md`, markdown(report));
    print(markdown(report));
    ok &&= report.checks.every((check) => check.pass);
  }

  print(`Traces and reports: ${out}`);

  return ok;
}

const commands = new Map([
  ["import", importCommand],
  ["score", scoreCommand],
  ["replay", replayCommand],
]);

const [command = "", ...rest] = process.argv.slice(2);

const run = commands.get(command);

if (run) {
  try {
    process.exitCode = (await run(rest)) ? 0 : 1;
  } catch (error) {
    progress(error instanceof Error ? error.message : "The eval failed.");
    process.exitCode = 2;
  }
} else {
  print(usage);
  process.exitCode = command ? 1 : 0;
}
