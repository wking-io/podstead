import { readFile } from "node:fs/promises";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { landingLayout, landingMarkup, landingStills } from "./src/landing-markup.ts";

const themeInit = new URL("src/generated/theme-init.js", import.meta.url);

function landingDocument(): Plugin {
  return {
    name: "podstead-landing-document",
    transformIndexHtml: {
      order: "pre",
      async handler(html) {
        const script = (await readFile(themeInit, "utf8")).trim();

        return html
          .replace("<!-- theme-init -->", `<script>${script}</script>`)
          .replace("<!-- landing-layout -->", landingLayout)
          .replace("<!-- landing-markup -->", landingMarkup)
          .replace("<!-- landing-stills -->", landingStills);
      },
    },
  };
}

function productionDocument(): Plugin {
  return {
    name: "podstead-production-document",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, { bundle }) {
        const scripts: Array<string> = [];

        return html
          .replaceAll(
            /<link rel="stylesheet" crossorigin href="\/(assets\/[^"]+\.css)">/g,
            (tag, fileName: string) => {
              const asset = bundle?.[fileName];

              if (!bundle || asset?.type !== "asset") {
                return tag;
              }

              // The landing page has one HTML entry. Its stylesheet ships in the document.
              delete bundle[fileName];

              return `<style>${String(asset.source)}</style>`;
            },
          )
          .replaceAll(
            /\s*<script type="module" crossorigin src="\/assets\/[^"]+\.js"><\/script>/g,
            (tag) => {
              scripts.push(tag.trim());

              return "";
            },
          )
          .replace("</body>", () => `${scripts.join("")}\n  </body>`);
      },
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [landingDocument(), productionDocument(), cloudflare({ persistState: mode !== "browser" })],
}));
