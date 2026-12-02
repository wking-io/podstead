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
    assert.ok((await client.listTools()).tools.some((tool) => tool.name === "list_podcasts"));
    const result = await client.callTool({ name: "list_podcasts", arguments: {} });
    assert.deepEqual(result.structuredContent, { result: { items: [], next: null } });
    assert.deepEqual(requests, [
      { path: "/api/v1/list_podcasts", authorization: "Bearer stdio-rehearsal-credential" },
    ]);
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
