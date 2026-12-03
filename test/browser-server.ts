import { test } from "@playwright/test";
import { createServer } from "node:net";
import { Option, Schema } from "effect";

const browserPortVariable = "PODSTEAD_BROWSER_PORT";

const decodeAddress = Schema.decodeUnknownOption(Schema.Struct({ port: Schema.Number }));

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();

    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = decodeAddress(server.address());

      server.close(() =>
        Option.isSome(address) ? resolve(address.value.port) : reject(new Error("No free port")),
      );
    });
  });
}

export async function reserveBrowserPort(): Promise<string> {
  const port = process.env[browserPortVariable] ?? String(await freePort());

  process.env[browserPortVariable] = port;

  return port;
}

export function browserOrigin(): string {
  const port = process.env[browserPortVariable];

  if (!port) {
    throw new Error(`${browserPortVariable} is set by the Playwright configuration`);
  }

  return `http://localhost:${port}`;
}

export function uniqueSlug(prefix: string): string {
  return `${prefix}-${Date.now()}-${test.info().workerIndex}`;
}
