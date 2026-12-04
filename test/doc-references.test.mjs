import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../", import.meta.url));

const excluded = [/(^|\/)node_modules\//, /(^|\/)vendor\//, /^docs\/releases\//, /^THIRD_PARTY/];

const pathSpan = /^(?:\.{1,2}\/)?[\w@.-]+(?:\/[\w@.-]+)+\/?$/;

const markdownTarget = /\.md(?:[#?].*)?$/;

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

function linkTarget(file, target) {
  return normalize(join(dirname(file), target.replace(/[#?].*$/, ""))).replace(/\/$/, "");
}

function candidates(file, target) {
  const clean = target.replace(/[#?].*$/, "").replace(/\/$/, "");
  const bases = [dirname(file), ...ancestors(file).reverse(), "."];

  return [...new Set(bases.map((base) => normalize(join(base, clean))))];
}

export function references(markdown) {
  const prose = markdown.replaceAll(/^(```|~~~)[\s\S]*?^\1/gm, "");

  const links = [...prose.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].flatMap(([, target]) =>
    /^(?:[a-z][\w+.-]*:|#|\/)/i.test(target) || markdownTarget.test(target)
      ? []
      : [{ kind: "link", target }],
  );

  const spans = [...prose.matchAll(/`([^`\n]+)`/g)].flatMap(([, target]) =>
    pathSpan.test(target) && !placeholder.test(target) && !markdownTarget.test(target)
      ? [{ kind: "path", target }]
      : [],
  );

  return [...links, ...spans];
}

export function missingReferences(file, markdown, exists, ignored) {
  return references(markdown).filter(({ kind, target }) => {
    const options = kind === "link" ? [linkTarget(file, target)] : candidates(file, target);

    return !options.some((option) => exists(option) || ignored(option));
  });
}

function ignoredPaths(paths) {
  return new Set(git(["check-ignore", "--no-index", "--stdin"], paths.join("\n")));
}

await test("a missing link or backticked repository path is reported", () => {
  const markdown = [
    "See [the script](scripts/missing.mjs), [the guide](README.md#setup) and `docs/other.md`.",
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
    ["scripts/missing.mjs", "src/missing-module.ts"],
  );
});

await test("agent-facing and repository markdown references existing files", () => {
  const files = tracked.filter(
    (file) => file.endsWith(".md") && !excluded.some((pattern) => pattern.test(file)),
  );

  const problems = files.flatMap((file) => {
    const found = references(readFileSync(join(root, file), "utf8")).flatMap(({ kind, target }) =>
      kind === "link" ? [linkTarget(file, target)] : candidates(file, target),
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
