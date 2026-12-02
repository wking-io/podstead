import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const sites = new URL("../", import.meta.url);

const output = new URL("dist/", sites);

for (const project of ["landing", "docs"]) {
  execFileSync("npm", ["run", "build"], {
    cwd: fileURLToPath(new URL(project, sites)),
    stdio: "inherit",
  });
}

await rm(output, { recursive: true, force: true });

await mkdir(output, { recursive: true });

await cp(new URL("landing/dist/", sites), output, { recursive: true });

await cp(new URL("docs/dist/", sites), new URL("docs/", output), { recursive: true });

await rm(new URL("docs/_headers", output));

const docsHeaders = await readFile(new URL("docs/dist/_headers", sites), "utf8");

const headers = await readFile(new URL("_headers", sites), "utf8");

await writeFile(new URL("_headers", output), headers + "\n" + docsHeaders);

await cp(new URL("robots.txt", sites), new URL("robots.txt", output));

await cp(new URL("docs/dist/llms.txt", sites), new URL("llms.txt", output));

await cp(new URL("_redirects", sites), new URL("_redirects", output));
