import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../", import.meta.url));

const excluded = [/(^|\/)node_modules\//, /(^|\/)vendor\//, /^docs\/releases\//, /^THIRD_PARTY/];

const pathSpan = /^(?:\.{1,2}\/)?[\w@.-]+(?:\/[\w@.-]+)+\/?$/;

const repositoryBlob = /^https:\/\/github\.com\/wking-io\/podstead\/(?:blob|tree)\/main\/([^#?]+)/;

const placeholder = /VERSION|SLUG|<|\$|~|\.\.\.$|^@|^\.podstead\//;

function git(args, input) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", input });

  return result.stdout.split("\n").filter(Boolean);
}

const tracked = git(["ls-files"]);

const known = new Set(tracked.flatMap((file) => [file, ...ancestors(file)]));

function ancestors(file) {
  const parts = file.split("/").slice(0, -1);

  return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}

function linkTarget(file, target, kind) {
  if (kind === "repository link") {
    return normalize(target).replace(/\/$/, "");
  }

  return normalize(join(dirname(file), target.replace(/[#?].*$/, ""))).replace(/\/$/, "");
}

function candidates(file, target) {
  const clean = target.replace(/[#?].*$/, "").replace(/\/$/, "");
  const bases = [dirname(file), ...ancestors(file).reverse(), "."];

  return [...new Set(bases.map((base) => normalize(join(base, clean))))];
}

export function references(markdown) {
  const prose = markdown.replaceAll(/^(```|~~~)[\s\S]*?^\1/gm, "");

  const links = [...prose.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].flatMap(([, target]) => {
    const blob = repositoryBlob.exec(target);

    if (blob) {
      return [{ kind: "repository link", target: blob[1] }];
    }

    return /^(?:[a-z][\w+.-]*:|#|\/)/i.test(target) ? [] : [{ kind: "link", target }];
  });

  const spans = [...prose.matchAll(/`([^`\n]+)`/g)].flatMap(([, target]) =>
    pathSpan.test(target) && !placeholder.test(target) ? [{ kind: "path", target }] : [],
  );

  return [...links, ...spans];
}

function checkedReferences(file, markdown) {
  const found = references(markdown);

  return file.endsWith(".mdx") ? found.filter(({ kind }) => kind !== "path") : found;
}

export function missingReferences(file, markdown, exists, ignored) {
  return checkedReferences(file, markdown).filter(({ kind, target }) => {
    const options = kind === "path" ? candidates(file, target) : [linkTarget(file, target, kind)];

    return !options.some((option) => exists(option) || ignored(option));
  });
}

function ignoredPaths(paths) {
  return new Set(git(["check-ignore", "--no-index", "--stdin"], paths.join("\n")));
}

await test("a missing link or backticked repository path is reported", () => {
  const markdown = [
    "See [the script](scripts/missing.mjs), [the guide](README.md#setup) and `docs/other.md`.",
    "Read [the old notes](docs/gone.md#intro) and [the source](https://github.com/wking-io/podstead/blob/main/src/gone.ts).",
    "[The README](https://github.com/wking-io/podstead/blob/main/README.md) still exists.",
    "Read `src/missing-module.ts`, `packages/ui/src/registry.ts` and `https://example.com/a/b`.",
    "```sh",
    "cat src/also-missing.ts",
    "```",
  ].join("\n");

  const found = missingReferences(
    "AGENTS.md",
    markdown,
    (path) => known.has(path),
    () => false,
  );

  assert.deepEqual(
    found.map(({ target }) => target),
    [
      "scripts/missing.mjs",
      "docs/gone.md#intro",
      "src/gone.ts",
      "docs/other.md",
      "src/missing-module.ts",
    ],
  );
});

await test("repository markdown and docs pages reference existing files", () => {
  const files = tracked.filter(
    (file) => /\.mdx?$/.test(file) && !excluded.some((pattern) => pattern.test(file)),
  );

  const problems = files.flatMap((file) => {
    const found = checkedReferences(file, readFileSync(join(root, file), "utf8")).flatMap(
      ({ kind, target }) =>
        kind === "path" ? candidates(file, target) : [linkTarget(file, target, kind)],
    );

    const ignored = ignoredPaths(found);

    return missingReferences(
      file,
      readFileSync(join(root, file), "utf8"),
      (path) => known.has(path),
      (path) => ignored.has(path),
    ).map(({ kind, target }) => `${file}: missing ${kind} ${target}`);
  });

  assert.deepEqual(problems, []);
});
