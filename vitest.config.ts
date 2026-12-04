import { readFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import type { Plugin } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { bindings } from "./test/bindings.ts";

const docsDirectory = fileURLToPath(new URL("./sites/docs/src/content/docs/", import.meta.url));

const snippetDirectory = fileURLToPath(new URL("./test/docs-snippets/", import.meta.url));

const docsSnippets = (): Plugin => ({
  name: "podstead-docs-snippets",
  resolveId(id) {
    const match = /^docs-snippet:(.+\.mdx)#(.+\.ts)$/.exec(id);

    return match ? `${snippetDirectory}${match[1]}/${match[2]}` : null;
  },
  load(id) {
    if (!id.startsWith(snippetDirectory)) {
      return null;
    }

    const page = dirname(id.slice(snippetDirectory.length));
    const title = basename(id);
    const source = readFileSync(`${docsDirectory}${page}`, "utf8");
    const fence = new RegExp(`\`\`\`ts title="${title}"\\n([\\s\\S]*?)\\n\`\`\``).exec(source);

    if (!fence) {
      throw new Error(`No ts code block titled ${title} in ${page}`);
    }

    return fence[1];
  },
});

export default defineConfig({
  plugins: [
    docsSnippets(),
    cloudflareTest({
      config: "./apps/worker/cloudflare.config.ts",
      miniflare: { bindings },
    }),
  ],
  test: { include: ["test/**/*.test.ts"], testTimeout: 30_000 },
});
