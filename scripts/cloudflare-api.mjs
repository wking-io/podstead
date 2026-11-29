import { z } from "zod";

// The installer uses the management API only from the operator's computer.
// Credentials never enter Worker configuration, logs, or setup state.
export class CloudflareError extends Error {
  constructor(status, codes, path) {
    super(
      `Cloudflare ${path} failed (HTTP ${status}${codes.length ? `; codes ${codes.join(", ")}` : ""}). Check the token permissions and account prerequisites in docs/install.md.`,
    );
    this.status = status;
    this.codes = codes;
  }
}

async function readResponse(response) {
  const reader = response.body?.getReader();
  const chunks = [];
  let size = 0;

  if (reader) {
    for (;;) {
      const { value, done } = await reader.read();

      if (done) {
        break;
      }

      size += value.length;

      if (size > 8 * 1024 ** 2) {
        await reader.cancel();
        throw new Error("Oversized API response");
      }

      chunks.push(value);
    }
  }

  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function cloudflareApi(token, fetcher = fetch) {
  if (!z.string().min(20).regex(/^\S+$/).safeParse(token).success) {
    throw new Error(
      "Supply a Cloudflare API token through CLOUDFLARE_API_TOKEN or --token-file. See docs/install.md.",
    );
  }

  async function request(path, method = "GET", body) {
    if (!path.startsWith("/") || path.startsWith("//") || path.includes("..")) {
      throw new Error("Invalid Cloudflare API path.");
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);

    try {
      const response = await fetcher(`https://api.cloudflare.com/client/v4${path}`, {
        method,
        redirect: "error",
        signal: controller.signal,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

      const data = await readResponse(response);

      if (!response.ok || data.success !== true) {
        throw new CloudflareError(
          response.status,
          (data.errors ?? []).map((e) => e.code).filter(Number.isInteger),
          path.split("?")[0],
        );
      }

      return data;
    } catch (error) {
      if (error instanceof CloudflareError) {
        throw error;
      }

      // Upstream responses and fetch errors may contain credentials. Do not relay them.
      throw new Error(
        `Cloudflare ${method} ${path.split("?")[0]} could not be completed. Rerun setup to reconcile saved progress; no write is retried automatically.`,
        { cause: error },
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    async get(path) {
      return (await request(path)).result;
    },
    async post(path, body) {
      return (await request(path, "POST", body)).result;
    },
    async list(path) {
      const items = [];

      for (let page = 1; page <= 1000; page++) {
        const data = await request(
          `${path}${path.includes("?") ? "&" : "?"}page=${page}&per_page=50`,
        );

        if (!Array.isArray(data.result)) {
          throw new Error(`Expected a list from ${path}.`);
        }

        items.push(...data.result);

        if (data.result.length < 50 || page >= (data.result_info?.total_pages ?? Infinity)) {
          return items;
        }
      }

      throw new Error("Too many Cloudflare results; narrow the account scope.");
    },
  };
}
