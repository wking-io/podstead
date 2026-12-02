import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { themes } from "../src/themes.ts";
import { applyTheme, initializeTheme } from "../src/theme-bootstrap.ts";

const assets = new URL("../public/figma/", import.meta.url);

const output = new URL("../public/themes/", import.meta.url);

const files = (await readdir(assets)).filter((file) => file.endsWith(".svg"));

const sources = await Promise.all(
  files.map(async (file) => ({ file, source: await readFile(new URL(file, assets), "utf8") })),
);

for (const theme of themes) {
  const directory = new URL(`${theme.id}/`, output);

  const fills = {
    "#FFF521": theme.colors.face,
    "#44D3FF": theme.colors.highlight,
    "#02A52E": theme.colors.underside,
    "#1E1E1E": theme.wordmarkShadow ?? theme.colors.shadow,
  };

  await mkdir(directory, { recursive: true });
  await Promise.all(
    sources.map(async ({ file, source }) => {
      const recolored = source.replaceAll(
        /(fill|stroke)="(#[\dA-Fa-f]{6}|black)"/g,
        (match, attribute, color) => {
          if (attribute === "stroke") {
            return `stroke="${theme.colors.outline}"`;
          }

          if (color === "black") {
            const replacement =
              file === "button-corner.svg" ? theme.colors.shadow : theme.colors.outline;

            return `fill="${replacement}"`;
          }

          return `fill="${fills[color] ?? color}"`;
        },
      );

      await writeFile(new URL(file, directory), recolored);
    }),
  );
}

await writeFile(
  new URL("../public/theme-init.js", import.meta.url),
  `(() => { const applyTheme = ${applyTheme.toString()}; const initializeTheme = ${initializeTheme.toString()}; initializeTheme(${JSON.stringify(themes)}); })();\n`,
);
