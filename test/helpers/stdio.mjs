import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

export async function verifyStdio(cli, directory) {
  const requests = [];

  const server = createServer((request, response) => {
    requests.push({ path: request.url, authorization: request.headers.authorization });
    request.resume();
    response.writeHead(200, { "Content-Type": "application/json" });

    if (request.url === "/api/v1/feedback_policy") {
      response.end(
        JSON.stringify({
          value: {
            mode: "off",
            repository: null,
            configured: false,
            delivery: "host-github",
          },
        }),
      );

      return;
    }

    if (request.url === "/api/v1/capabilities") {
      response.end(
        JSON.stringify({
          value: {
            version: "0.1.0",
            actor: { id: "agent:rehearsal", kind: "agent" },
            operations: [
              {
                name: "list_podcasts",
                capability: "podcasts:read",
                mutates: false,
                available: true,
                description: "List accessible podcasts.",
              },
              {
                name: "prepare_upload",
                capability: "assets:upload",
                mutates: true,
                available: true,
                description: "Start or resume a binary upload.",
              },
              {
                name: "publish_release",
                capability: "releases:publish",
                mutates: true,
                available: false,
                description: "Publish a prepared release.",
              },
            ],
            features: {},
            scheduleRevocationPolicy: "accepted",
          },
        }),
      );

      return;
    }

    response.end(JSON.stringify({ value: { items: [], next: null } }));
  });

  await new Promise((accept) => {
    server.listen(0, "127.0.0.1", accept);
  });
  const address = server.address();
  const client = new Client({ name: "packaged-stdio-rehearsal", version: "1" });

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, "mcp", "--stdio"],
    cwd: directory,
    env: {
      PODSTEAD_URL: `http://127.0.0.1:${address.port}`,
      PODSTEAD_PROFILE: join(directory, "stdio-connection.json"),
      PODSTEAD_MCP_TOKEN: "stdio-rehearsal-credential",
    },
    stderr: "pipe",
  });

  const errors = [];
  transport.stderr?.on("data", (chunk) => errors.push(String(chunk)));
  let pid;

  try {
    await client.connect(transport);
    pid = transport.pid;
    assert.ok(pid);
    const instructions = client.getInstructions() ?? "";
    assert.equal(instructions.includes("prepare_ui_feedback"), false);
    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === "list_podcasts"));
    assert.equal(
      tools.some((tool) => tool.name === "publish_release"),
      false,
    );
    const uploadTool = tools.find((tool) => tool.name === "upload_file");
    assert.ok(uploadTool?.annotations);
    assert.equal(uploadTool.annotations.readOnlyHint, false);
    assert.equal(uploadTool.annotations.idempotentHint, true);
    const result = await client.callTool({ name: "list_podcasts", arguments: {} });
    assert.deepEqual(result.structuredContent, { result: { items: [], next: null } });
    assert.deepEqual(
      requests.map((entry) => entry.path).sort((a, b) => a.localeCompare(b)),
      ["/api/v1/capabilities", "/api/v1/feedback_policy", "/api/v1/list_podcasts"],
    );
    assert.ok(
      requests.every((entry) => entry.authorization === "Bearer stdio-rehearsal-credential"),
    );
    assert.equal(errors.join(""), "");
  } finally {
    await client.close();
    await new Promise((accept, reject) => {
      server.close((error) => (error ? reject(error) : accept()));
      server.closeAllConnections();
    });
  }

  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
}
