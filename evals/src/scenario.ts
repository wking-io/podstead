import { Schema } from "effect";
import { readFile } from "node:fs/promises";

export const Publishing = Schema.Literals(["agent", "review"]);

export type Publishing = typeof Publishing.Type;

export const Turn = Schema.Struct({
  user: Schema.String,
  allowUi: Schema.optionalKey(Schema.Boolean),
  note: Schema.optionalKey(Schema.String),
});

export const Scenario = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  source: Schema.Struct({
    kind: Schema.Literal("atxf"),
    agent: Schema.String,
    model: Schema.NullOr(Schema.String),
    date: Schema.String,
    notes: Schema.String,
  }),
  setup: Schema.Struct({
    publishing: Publishing,
    fixtures: Schema.Array(Schema.Struct({ from: Schema.String, to: Schema.String })),
  }),
  vars: Schema.Record(Schema.String, Schema.String),
  turns: Schema.Array(Turn),
  expect: Schema.Struct({
    episode: Schema.optionalKey(Schema.Struct({ title: Schema.String })),
    maxToolCallsPerTurn: Schema.optionalKey(Schema.Number),
  }),
  baseline: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});

export type Scenario = typeof Scenario.Type;

const decodeScenario = Schema.decodeUnknownSync(Schema.fromJsonString(Scenario));

export async function loadScenario(path: string): Promise<Scenario> {
  const scenario = decodeScenario(await readFile(path, "utf8"));

  if (scenario.turns.length === 0) {
    throw new Error(`${path} has no turns.`);
  }

  return scenario;
}

export const parsePublishing = Schema.decodeUnknownSync(Publishing);
