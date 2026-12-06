import { basename } from "node:path";
import { parseAtxf } from "./atxf.ts";
import { redact } from "./redact.ts";
import type { Scenario } from "./scenario.ts";

const reviewNote = (text: string) => {
  if (text.startsWith("[From ")) {
    return "REVIEW: sent by another session, not the user. Usually drop it.";
  }

  return /\[Attached (?:image|file)/.test(text)
    ? "REVIEW: had an attachment. Replace it with a fixture or describe it."
    : null;
};

export function draftScenario(source: string, file: string, names: Array<string>): Scenario {
  const session = parseAtxf(source);
  const vars = new Map<string, string>();

  const turns = session.trace.events.flatMap((event) => {
    if (event.kind !== "user") {
      return [];
    }

    const redacted = redact(event.text, names);

    for (const [key, value] of redacted.vars) {
      vars.set(key, value);
    }

    const note = reviewNote(event.text);

    return [note ? { user: redacted.text, note } : { user: redacted.text }];
  });

  return {
    id: basename(file).replace(/\.[^.]+$/, ""),
    title: "REVIEW: describe what the user was trying to do",
    source: {
      kind: "atxf",
      agent: session.agent,
      model: session.model,
      date: new Date().toISOString().slice(0, 10),
      notes: "REVIEW: say what was cut or changed from the original session.",
    },
    setup: { publishing: "review", fixtures: [] },
    vars: Object.fromEntries(vars),
    turns,
    expect: { maxToolCallsPerTurn: 25 },
    baseline: {},
  };
}
