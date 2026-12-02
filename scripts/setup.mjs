import { randomBytes } from "node:crypto";
import { Effect, FileSystem } from "effect";
import { NodeRuntime, NodeServices } from "@effect/platform-node";

if (!process.argv.includes("--local")) {
  await import("./install-alchemy.mjs");
} else {
  NodeRuntime.runMain(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;

      const vars = yield* fs
        .readFileString(".dev.vars")
        .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")));

      let token = vars.match(/^MCP_TOKEN=["']?([a-zA-Z0-9_-]{32,})["']?\s*$/m)?.[1];

      if (!token) {
        if (/^MCP_TOKEN=/m.test(vars)) {
          return yield* Effect.fail(new Error("Invalid MCP_TOKEN in .dev.vars."));
        }

        token = randomBytes(32).toString("hex");
        yield* fs.writeFileString(
          ".dev.vars",
          vars.replace(/\n?$/, "\n") + `MCP_TOKEN=${token}\n`,
          { mode: 0o600 },
        );
        yield* fs.chmod(".dev.vars", 0o600);
      }

      yield* fs.writeFileString(
        "mcp-dev-key.local.json",
        JSON.stringify({ MCP_TOKEN: token }, null, 2) + "\n",
        { mode: 0o600 },
      );
      yield* fs.chmod("mcp-dev-key.local.json", 0o600);
      console.log(
        "Local development ready. Run npm run build, then npm run dev. Scoped credentials can be created with podstead grant create; the legacy local key is draft-only.",
      );
    }).pipe(Effect.provide(NodeServices.layer)),
  );
}
