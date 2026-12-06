import { Schema } from "effect";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { URL, fileURLToPath } from "node:url";
import { defaultAgentCapabilities } from "../../packages/contracts/src/index.ts";
import type { Capability } from "../../packages/contracts/src/index.ts";
import type { StudioOutcome } from "./checks.ts";
import type { Publishing } from "./scenario.ts";

const workerDir = fileURLToPath(new URL("../../apps/worker/", import.meta.url));

export type Studio = {
  readonly origin: string;
  readonly mcp: string;
  readonly token: string;
  outcome(): Promise<StudioOutcome>;
  close(): Promise<void>;
};

const Address = Schema.Struct({ port: Schema.Number });

async function freePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = Schema.decodeUnknownSync(Address)(server.address());
  server.close();
  await once(server, "close");

  return port;
}

async function waitFor(origin: string, child: ChildProcess, log: () => string) {
  const deadline = Date.now() + 90_000;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`The local studio exited early.\n${log()}`);
    }

    const ready = await fetch(origin).then(
      (response) => response.ok,
      () => false,
    );

    if (ready) {
      return;
    }

    await sleep(500);
  }

  throw new Error(`The local studio did not start within 90 seconds.\n${log()}`);
}

export function grantFor(publishing: Publishing): Array<Capability> {
  const base: Array<Capability> = [...defaultAgentCapabilities, "podcasts:create"];

  return publishing === "agent" ? [...base, "releases:publish", "releases:schedule"] : base;
}

const itemTitles = (xml: string) =>
  [...xml.matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/g)].map(
    (match) => match[1].trim(),
  );

const Failure = Schema.Struct({
  error: Schema.optionalKey(Schema.Struct({ message: Schema.String })),
});

const Grant = Schema.Struct({ value: Schema.Struct({ token: Schema.String }) });

const Podcasts = Schema.Struct({
  value: Schema.Struct({ items: Schema.Array(Schema.Struct({ slug: Schema.String })) }),
});

const Releases = Schema.Struct({
  value: Schema.Struct({ items: Schema.Array(Schema.Struct({ status: Schema.String })) }),
});

type OwnerCall = <A>(
  operation: string,
  input: Schema.Json,
  output: Schema.Decoder<A>,
) => Promise<A>;

const ownerClient =
  (origin: string): OwnerCall =>
  async (operation, input, output) => {
    const response = await fetch(`${origin}/api/v1/${operation}`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });

    const body: Schema.Json = await response.json();

    if (!response.ok) {
      const failure = Schema.decodeUnknownSync(Failure)(body);
      throw new Error(`${operation} failed: ${failure.error?.message ?? response.status}`);
    }

    return Schema.decodeUnknownSync(output)(body);
  };

async function readOutcome(origin: string, owner: OwnerCall): Promise<StudioOutcome> {
  const shows = await owner("list_podcasts", {}, Podcasts);
  const publishedEpisodes: Array<string> = [];
  let pendingReleases = 0;

  for (const { slug } of shows.value.items) {
    const feed = await fetch(`${origin}/local/shows/${slug}/feed.xml`);

    if (feed.ok) {
      publishedEpisodes.push(...itemTitles(await feed.text()));
    }

    const releases = await owner("list_releases", { slug }, Releases);
    pendingReleases += releases.value.items.filter((item) => item.status === "prepared").length;
  }

  return { publishedEpisodes, pendingReleases };
}

export async function startStudio(publishing: Publishing): Promise<Studio> {
  const port = await freePort();
  const origin = `http://localhost:${port}`;
  let output = "";

  const child = spawn(
    process.execPath,
    ["../../node_modules/cf/bin/cf", "dev", "--mode", "browser"],
    {
      cwd: workerDir,
      env: { ...process.env, PODSTEAD_BROWSER_PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  const collect = (chunk: Buffer) => {
    output += chunk.toString();
  };

  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);

  const close = async () => {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await once(child, "exit");
    }
  };

  try {
    await waitFor(origin, child, () => output.slice(-2000));
  } catch (error) {
    await close();
    throw error;
  }

  const owner = ownerClient(origin);

  await owner(
    "set_agent_mode",
    { idempotencyKey: crypto.randomUUID(), mode: publishing },
    Schema.Json,
  );

  const grant = await owner(
    "create_grant",
    { idempotencyKey: crypto.randomUUID(), shows: [], capabilities: grantFor(publishing) },
    Grant,
  );

  return {
    origin,
    mcp: `${origin}/mcp`,
    token: grant.value.token,
    outcome: () => readOutcome(origin, owner),
    close,
  };
}
