import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import { test } from "node:test";

const output = new URL("../dist/", import.meta.url);

async function filesWithin(directory) {
  const entries = await readdir(directory, { withFileTypes: true });

  const groups = await Promise.all(
    entries.map(async (entry) => {
      const file = new URL(entry.name + (entry.isDirectory() ? "/" : ""), directory);

      return entry.isDirectory() ? filesWithin(file) : [file];
    }),
  );

  return groups.flat();
}

const files = await filesWithin(output);

const paths = new Set(files.map((file) => file.href.slice(output.href.length)));

const htmlFiles = files.filter((file) => file.pathname.endsWith(".html"));

export function missingAgentSurfaces(html) {
  return [
    ["agent directive", /data-ai-agent-directive/],
    ["WebMCP", /name="nimbus-webmcp"/],
  ].flatMap(([name, pattern]) => (pattern.test(html) ? [] : [name]));
}

await test("a docs page without the agent directive or WebMCP is reported", () => {
  assert.deepEqual(missingAgentSurfaces("<html><body>Docs</body></html>"), ["agent directive", "WebMCP"]);
});

await test("every docs page carries the agent directive and WebMCP", async () => {
  const docsPages = htmlFiles.filter((file) => file.pathname.includes("/dist/docs/"));

  assert.ok(docsPages.length >= 29);

  for (const file of docsPages) {
    assert.deepEqual(missingAgentSurfaces(await readFile(file, "utf8")), [], file.pathname);
  }
});

await test("published pages and assets resolve under the production base path", async () => {
  assert.ok(htmlFiles.length >= 29);

  for (const file of htmlFiles) {
    const html = await readFile(file, "utf8");
    const page = new URL(file.href.slice(output.href.length), "https://podstead.wking.dev/");

    assert.ok(!html.includes("/docs/docs/"), file.pathname);
    assert.doesNotMatch(html, /rel="canonical" href="https:\/\/example\.com/);

    for (const match of html.matchAll(/(?:href|src)="([^"#]+)"/g)) {
      const target = new URL(match[1].replaceAll("&amp;", "&"), page);

      if (target.origin !== page.origin) {
        continue;
      }

      const path = decodeURIComponent(target.pathname.slice(1));

      const found =
        paths.has(path) ||
        paths.has(`${path}index.html`) ||
        paths.has(`${path}/index.html`) ||
        paths.has(`${path.replace(/\/$/, "")}.html`);

      assert.ok(found, `${page.pathname} links to missing ${target.pathname}`);
    }
  }
});

await test("the landing build publishes only the two standalone SVGs per theme", async () => {
  const { themes } = await import("../landing/src/themes.ts");

  const expected = themes.flatMap(({ id }) => [
    `themes/${id}/favicon.svg`,
    `themes/${id}/pencil-cursor.svg`,
  ]);

  assert.deepEqual(new Set([...paths].filter((path) => path.startsWith("themes/"))), new Set(expected));
});

await test("onboarding is linked for agents but excluded from human discovery", async () => {
  const setup = await readFile(new URL("setup.md", output), "utf8");
  const headers = await readFile(new URL("_headers", output), "utf8");

  assert.match(setup, /docs\/start\/install\/index\.md/);

  for (const [, page] of setup.matchAll(/https:\/\/podstead\.wking\.dev\/docs\/([\w/-]+)\/index\.md\b/g)) {
    assert.ok(paths.has(`docs/${page}/index.md`), `Missing published guide: ${page}`);
    await access(new URL(`../docs/src/content/docs/${page}.mdx`, import.meta.url));
  }

  assert.match(setup, /docs\/start\/install\/#choosing-your-hostnames/);
  assert.match(
    await readFile(new URL("docs/start/install/index.html", output), "utf8"),
    /id="choosing-your-hostnames"/,
  );
  assert.match(
    await readFile(new URL("docs/start/install/index.md", output), "utf8"),
    /## Choosing your hostnames/,
  );
  assert.match(headers, /\/setup\.md\n(?: {2}.+\n)* {2}X-Robots-Tag: noindex, nofollow/);
  assert.match(headers, /Cache-Control: no-cache/);
  assert.doesNotMatch(headers, /\/\*\n {2}X-Robots-Tag: noindex/);

  const discoveryFiles = files.filter((file) =>
    /(?:llms(?:-full)?\.txt|sitemap[^/]*\.xml)$/.test(file.pathname),
  );

  assert.ok(discoveryFiles.length > 5);

  for (const path of ["llms.txt", "docs/llms.txt"]) {
    assert.match(
      await readFile(new URL(path, output), "utf8"),
      /\[Set up Podstead\]\(https:\/\/podstead\.wking\.dev\/setup\.md\)/,
    );
  }

  for (const file of discoveryFiles.filter(
    (file) => !["llms.txt", "docs/llms.txt"].includes(file.href.slice(output.href.length)),
  )) {
    assert.doesNotMatch(await readFile(file, "utf8"), /\/setup\.md/, file.pathname);
  }

  for (const file of htmlFiles.filter((file) => file.pathname.includes("/docs/"))) {
    assert.doesNotMatch(await readFile(file, "utf8"), /href="[^"]*\/setup\.md/);
  }
});

await test("agent documentation and search ship alongside the human pages", async () => {
  const index = await readFile(new URL("docs/llms.txt", output), "utf8");
  const localUi = await readFile(new URL("docs/agents/local-ui/index.md", output), "utf8");

  const operationNames = Object.keys(
    JSON.parse(await readFile(new URL("docs/operations.json", output), "utf8")),
  );

  assert.match(index, /https:\/\/podstead\.wking\.dev\/docs\/start\/llms\.txt/);
  assert.match(localUi, /Podstead has no admin pages/);
  assert.match(localUi, /Only when the user asks to see or edit something visually/);
  assert.ok(operationNames.includes("prepare_release"));
  assert.ok(!operationNames.includes("open_view"));
  assert.ok(operationNames.includes("create_upload_link"));
  assert.ok(operationNames.includes("prepare_ui_feedback"));
  assert.ok(operationNames.includes("import_episode"));
  await access(new URL("docs/architecture/local-workspace/index.md", output));
  await access(new URL("docs/guides/migration/index.md", output));
  await access(new URL("docs/pagefind/pagefind.js", output));
  assert.match(
    await readFile(new URL("docs/index.html", output), "utf8"),
    /rel="alternate" type="text\/markdown"/,
  );
});
