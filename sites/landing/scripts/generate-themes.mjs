import { mkdir, readdir, readFile, unlink } from "node:fs/promises";
import { themes } from "../src/themes.ts";
import { applyTheme, initializeTheme } from "../src/theme-bootstrap.ts";
import { writeGeneratedAsset } from "./write-generated-asset.mjs";

const assets = new URL("../assets/figma/", import.meta.url);

const output = new URL("../public/themes/", import.meta.url);

const generated = new URL("../src/generated/", import.meta.url);

const pencil = await readFile(new URL("./pencil-cursor.svg", import.meta.url), "utf8");

const inlineColors = {
  "#FFF521": "var(--theme-face, #FFF521)",
  "#44D3FF": "var(--theme-highlight, #44D3FF)",
  "#02A52E": "var(--theme-underside, #02A52E)",
  "#1E1E1E": "var(--theme-outline, #1E1E1E)",
  black: "var(--theme-outline, #1E1E1E)",
};

function inlineColor(file, attribute, color) {
  if (attribute === "stroke") {
    return inlineColors.black;
  }

  const replacement = inlineColors[color];

  if (!replacement) {
    throw new Error(`No theme role for ${attribute} ${color} in ${file}.`);
  }

  return replacement;
}

function inlineLayer(file, source) {
  const root = source.match(/<svg\b[^>]*>/)?.[0] ?? "";
  const rootAttribute = (name) => root.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
  const prefix = file.replace(/\.svg$/, "");
  const referenced = new Set(Array.from(source.matchAll(/url\(#([^)]+)\)/g), (match) => match[1]));

  const body = source
    .slice(source.indexOf(root) + root.length, source.lastIndexOf("</svg>"))
    .replaceAll(/\sid="([^"]*)"/g, (match, id) =>
      referenced.has(id) ? ` id="${prefix}-${id}"` : "",
    )
    .replaceAll(/url\(#([^)]+)\)/g, (match, id) => `url(#${prefix}-${id})`)
    .replaceAll(
      /(fill|stroke)="(#[\dA-Fa-f]{6}|black)"/g,
      (match, attribute, color) => `style="${attribute}: ${inlineColor(file, attribute, color)}"`,
    )
    .replaceAll(/>\s+</g, "><")
    .trim();

  return {
    width: Number(rootAttribute("width")),
    height: Number(rootAttribute("height")),
    viewBox: rootAttribute("viewBox"),
    body,
  };
}

const files = (await readdir(assets)).filter((file) => file.endsWith(".svg"));

const sources = new Map(
  await Promise.all(
    files.map(async (file) => [file, await readFile(new URL(file, assets), "utf8")]),
  ),
);

function faviconLayer(file, colors) {
  const source = sources.get(file);

  const fills = {
    "#FFF521": colors.face,
    "#44D3FF": colors.highlight,
    "#02A52E": colors.underside,
    "#1E1E1E": colors.outline,
    black: colors.outline,
  };

  return source
    .slice(source.indexOf(">") + 1, source.lastIndexOf("</svg>"))
    .replaceAll(
      /(fill|stroke)="(#[\dA-Fa-f]{6}|black)"/g,
      (match, attribute, color) =>
        `${attribute}="${attribute === "stroke" ? colors.outline : fills[color] ?? color}"`,
    )
    .trim();
}

async function removeRecoloredLayersFromEarlierBuilds(directory) {
  for (const file of await readdir(directory)) {
    if (file.endsWith(".svg") && file !== "favicon.svg" && file !== "pencil-cursor.svg") {
      await unlink(new URL(file, directory));
    }
  }
}

for (const theme of themes) {
  const directory = new URL(`${theme.id}/`, output);
  await mkdir(directory, { recursive: true });
  await removeRecoloredLayersFromEarlierBuilds(directory);

  const fill = faviconLayer("p-fill.svg", theme.colors);
  const stroke = faviconLayer("p-stroke.svg", theme.colors);

  const favicon = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 320 320">
<rect width="320" height="320" fill="${theme.colors.background}"/>
<g transform="translate(75.55 25.796)">
<g transform="translate(2.122 1.75)">${fill}</g>
<g fill="none">${stroke}</g>
</g>
</svg>
`;

  const cursor = Object.entries(theme.colors).reduce(
    (source, [role, color]) => source.replaceAll(`var(--theme-${role})`, color),
    pencil,
  );

  await writeGeneratedAsset(new URL("pencil-cursor.svg", directory), cursor);
  await writeGeneratedAsset(new URL("favicon.svg", directory), favicon);
}

await mkdir(generated, { recursive: true });

await writeGeneratedAsset(
  new URL("figma-layers.json", generated),
  JSON.stringify(
    Object.fromEntries(
      Array.from(sources, ([file, source]) => [file.replace(/\.svg$/, ""), inlineLayer(file, source)]),
    ),
  ),
);

await writeGeneratedAsset(
  new URL("theme-init.js", generated),
  `(() => { const applyTheme = ${applyTheme.toString()}; const initializeTheme = ${initializeTheme.toString()}; initializeTheme(${JSON.stringify(themes)}); })();\n`,
);
