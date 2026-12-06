import { Schema } from "effect";
import { userInfo } from "node:os";

const publicHosts = [
  "localhost",
  "127.0.0.1",
  "podstead.wking.dev",
  "github.com",
  "raw.githubusercontent.com",
  "developers.cloudflare.com",
  "dash.cloudflare.com",
];

export const defaultVars = new Map([
  ["hostname-zone-identifier", "podcasts.example.com"],
  ["dns-zone-identifier", "example.com"],
  ["internal-hostname", "studio.example.com"],
  ["resource-identifier", "Example Show"],
  ["email", "owner@example.com"],
]);

export type Redaction = {
  readonly text: string;
  readonly vars: Map<string, string>;
};

const escapePattern = (value: string) => value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

const publicHost = (host: string) =>
  publicHosts.some(
    (allowed) => host.toLowerCase() === allowed || host.toLowerCase().endsWith(`.${allowed}`),
  );

const privateUrl = (match: string, host: string, rest: string) => {
  if (publicHost(host)) {
    return match;
  }

  return `https://example.com${rest.startsWith("/") ? rest.replace(/[^/]+$/, "") : "/"}`;
};

export function redact(input: string, names: ReadonlyArray<string> = []): Redaction {
  const vars = new Map<string, string>();

  const placeholder = (kind: string) => {
    vars.set(kind, defaultVars.get(kind) ?? "example");

    return `{{${kind}}}`;
  };

  let text = input
    .replaceAll(
      /raw\.githubusercontent\.com\/\[redacted:[a-z0-9-]+\]/g,
      "raw.githubusercontent.com/wking-io/podstead",
    )
    .replaceAll(/\[redacted:([a-z0-9-]+)\]/g, (_match, kind: string) => placeholder(kind))
    .replaceAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, () => placeholder("email"))
    .replaceAll(/(?:\/Users|\/home)\/[^/\s"']+/g, "~")
    .replaceAll(/https?:\/\/([a-z0-9.-]+)([^\s)"'>]*)/gi, privateUrl);

  for (const name of names.filter(Boolean)) {
    text = text.replaceAll(new RegExp(String.raw`\b${escapePattern(name)}\b`, "gi"), "{{user}}");
    vars.set("user", "the user");
  }

  return { text, vars };
}

export function fill(template: string, vars: ReadonlyMap<string, string>) {
  return template.replaceAll(
    /\{\{([a-z0-9-]+)\}\}/g,
    (match, key: string) => vars.get(key) ?? match,
  );
}

const decodeJson = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json));

function redactLeaves(value: Schema.Json, names: ReadonlyArray<string>): Schema.Json {
  if (Schema.is(Schema.String)(value)) {
    return redact(value, names).text;
  }

  if (Array.isArray(value)) {
    return value.map((item: Schema.Json) => redactLeaves(item, names));
  }

  if (value !== null && Schema.is(Schema.Record(Schema.String, Schema.Json))(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, redactLeaves(item, names)]),
    );
  }

  return value;
}

const localUser = () => {
  const name = userInfo().username;

  return name.length >= 3 ? [name] : [];
};

export function redactJson<T>(value: T, decode: (json: Schema.Json) => T): T {
  return decode(redactLeaves(decodeJson(JSON.stringify(value)), localUser()));
}
