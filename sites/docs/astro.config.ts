import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import nimbus, { defineConfig as defineNimbusConfig } from "@cloudflare/nimbus-docs";
import { tableScroll } from "@cloudflare/nimbus-docs/markdown";

const nimbusConfig = defineNimbusConfig({
  site: "https://podstead.wking.dev",
  title: "Podstead",
  description: "Host your podcast on your own Cloudflare account. Set up, publish, and manage it with your agent.",
  locale: "en",
  homeLabel: "Overview",
  github: "https://github.com/wking-io/podstead",
  editPattern: "https://github.com/wking-io/podstead/edit/main/sites/docs/{path}",
  socialImageAlt: "Podstead documentation",
  agents: { discovery: false },
  head: [
    {
      tag: "script",
      attrs: {
        src: "https://cdn.usefathom.com/script.js",
        "data-site": "YFYDWIUY",
        "data-included-domains": "podstead.wking.dev",
        "data-spa": "auto",
        defer: "defer",
      },
    },
  ],
  sidebar: {
    items: [
      "index",
      { label: "Start here", autogenerate: { directory: "start" } },
      { label: "Features", link: "/features/" },
      { label: "Guides", autogenerate: { directory: "guides" } },
      { label: "Agents and task views", autogenerate: { directory: "agents" } },
      { label: "Reference", autogenerate: { directory: "reference" } },
      { label: "Architecture", autogenerate: { directory: "architecture" } },
      "contributing",
      { label: "Podstead home", link: "https://podstead.wking.dev/" },
    ],
  },
});

export default defineConfig({
  base: "/docs",
  trailingSlash: "always",
  output: "static",
  vite: { plugins: [tailwindcss()] },
  prefetch: { prefetchAll: true, defaultStrategy: "hover" },
  integrations: [
    nimbus(nimbusConfig, {
      rules: {
        "nimbus/frontmatter-shape": "error",
        "nimbus/internal-link": "error",
      },
      markdown: {
        hastPlugins: [tableScroll()],
        features: { headingAttributes: true },
      },
    }),
  ],
});
