import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { checkTsx } from "@podstead/ui/checks";

async function checkDirectory(directory) {
  const errors = [];

  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);

    if (entry.isDirectory()) {
      errors.push(...(await checkDirectory(file)));
    } else if (/\.[jt]sx?$/.test(file)) {
      errors.push(...checkTsx(await readFile(file, "utf8"), file));
    } else if (file.endsWith(".css")) {
      errors.push(`${file}: Use @podstead/ui/style.css and shared composition primitives.`);
    }
  }

  return errors;
}

const errors = await checkDirectory("src");

if (errors.length) {
  process.stderr.write(errors.join("\n") + "\n");
  process.exitCode = 1;
} else {
  process.stdout.write(
    "UI source guardrails passed. Review behavior and phone layouts before sharing.\n",
  );
}
