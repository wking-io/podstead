import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, matchesGlob } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import cloudflare from "@cloudflare/oxlint-config";

const root = fileURLToPath(new URL("../", import.meta.url));

const cases = JSON.parse(
  await readFile(new URL("../tools/oxlint/rule-parity.json", import.meta.url), "utf8"),
);

const rules = [...new Set(cases.map(({ rule }) => rule))];

await test("Cloudflare's twelve quality rules preserve the recorded anti-slop behavior", async () => {
  const directory = await mkdtemp(join(tmpdir(), "podstead-rule-parity-"));

  try {
    await Promise.all(cases.map(({ code }, i) => writeFile(join(directory, `${i}.ts`), code)));
    const findings = [];

    for (const name of ["anti-slop", "quality"]) {
      const plugin =
        name === "anti-slop"
          ? { name, specifier: join(root, "tools/oxlint/anti-slop/index.ts") }
          : cloudflare.jsPlugins.find((entry) => entry.name === "quality");

      assert.ok(plugin, "The Cloudflare preset must retain its quality plugin");
      const config = join(directory, `${name}.json`);
      await writeFile(
        config,
        JSON.stringify({
          categories: { correctness: "off" },
          jsPlugins: [plugin],
          rules: Object.fromEntries(rules.map((rule) => [`${name}/${rule}`, "error"])),
        }),
      );

      const result = spawnSync(
        join(root, "node_modules/.bin/oxlint"),
        [
          "--config",
          config,
          "--format=json",
          "--no-ignore",
          ...cases.map((_, i) => join(directory, `${i}.ts`)),
        ],
        { cwd: root, encoding: "utf8", maxBuffer: 20_000_000 },
      );

      assert.equal(result.status, 1, result.stderr || result.stdout);
      const { diagnostics } = JSON.parse(result.stdout);
      const counts = cases.map(() => 0);

      for (const diagnostic of diagnostics) {
        const index = Number(basename(diagnostic.filename, ".ts"));

        if (diagnostic.code === `${name}(${cases[index]?.rule})`) {
          counts[index]++;
        }
      }

      cases.forEach(({ rule, kind, index }, i) => {
        assert.equal(counts[i] > 0, kind === "invalid", `${name}/${rule} ${kind} example ${index}`);
      });
      findings.push(counts);
    }

    assert.deepEqual(findings[1], findings[0]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test("native rules retain their prior severity for source and test files", async () => {
  const baseline = JSON.parse(
    await readFile(new URL("../tools/oxlint/native-policy.json", import.meta.url), "utf8"),
  );

  const result = spawnSync(join(root, "node_modules/.bin/oxlint"), ["--print-config"], {
    cwd: root,
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  const config = JSON.parse(result.stdout);

  for (const extension of ["js", "jsx", "ts", "tsx", "mjs", "mts", "cjs", "cts"]) {
    for (const file of [`src/example.${extension}`, `test/example.test.${extension}`]) {
      const effective = { ...config.rules };

      for (const override of config.overrides) {
        if (override.files.some((pattern) => matchesGlob(file, pattern))) {
          Object.assign(effective, override.rules);
        }
      }

      for (const [rule, expected] of Object.entries(baseline.rules)) {
        const actual = effective[rule];
        assert.equal(level(actual), level(expected), `${file}: ${rule}`);

        if (Array.isArray(expected)) {
          assert.deepEqual(actual, expected, `${file}: ${rule} options`);
        }
      }
    }
  }
});

function level(value) {
  return Array.isArray(value) ? value[0] : value;
}
