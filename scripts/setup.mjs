import { readFile, writeFile, chmod } from "node:fs/promises";
import { randomBytes } from "node:crypto";

if (!process.argv.includes("--local")) {
  await import("./install-alchemy.mjs");
} else {
  let vars = "";

  try {
    vars = await readFile(".dev.vars", "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }

  let token = vars.match(/^MCP_TOKEN=["']?([a-zA-Z0-9_-]{32,})["']?\s*$/m)?.[1];

  if (!token) {
    if (/^MCP_TOKEN=/m.test(vars)) {
      throw new Error("Invalid MCP_TOKEN in .dev.vars.");
    }

    token = randomBytes(32).toString("hex");
    await writeFile(".dev.vars", vars.replace(/\n?$/, "\n") + `MCP_TOKEN=${token}\n`, {
      mode: 0o600,
    });
    await chmod(".dev.vars", 0o600);
  }

  await writeFile("mcp-dev-key.local.json", JSON.stringify({ MCP_TOKEN: token }, null, 2) + "\n", {
    mode: 0o600,
  });
  await chmod("mcp-dev-key.local.json", 0o600);
  console.log(
    "Local development ready. Run npm run build, then npm run dev. Scoped credentials can be created with podstead grant create; the legacy local key is draft-only.",
  );
}
