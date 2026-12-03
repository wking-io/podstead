import { readFile } from "node:fs/promises";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { landingMarkup, landingPreloads } from "./src/landing-markup.ts";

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
          .replace("<!-- landing-preloads -->", landingPreloads)
          .replace("<!-- landing-markup -->", landingMarkup);
      },
    },
  };
}

function inlineStylesheet(): Plugin {
  return {
    name: "podstead-inline-stylesheet",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, { bundle }) {
        return html.replaceAll(
          /<link rel="stylesheet" crossorigin href="\/(assets\/[^"]+\.css)">/g,
          (tag, fileName: string) => {
            const asset = bundle?.[fileName];

            return asset?.type === "asset" ? `<style>${String(asset.source)}</style>` : tag;
          },
        );
      },
    },
  };
}

export default defineConfig({
  plugins: [landingDocument(), inlineStylesheet(), cloudflare()],
});
