import React from "react";
import { createRoot } from "react-dom/client";
import { Effect, Option, Schema } from "effect";
import { App } from "@modelcontextprotocol/ext-apps";
import { TaskView, TaskFrame, ErrorState, LoadingState } from "../../../packages/ui/src/index";
import type { OperationClient } from "../../../packages/ui/src/index";
import { operations } from "../../../packages/contracts/src/index";
import type { Input } from "../../../packages/contracts/src/index";
import { createClient, call, upload } from "../../../packages/sdk/src/index";
import { mcpTransport } from "./mcp-transport";
import { hostTransition } from "./host-state";
import type { HostState, HostEvent } from "./host-state";
import { resolveMediaType } from "./media-type";
import ui from "../../../packages/ui/package.json" with { type: "json" };
import "../../../packages/ui/src/style.css";

document.documentElement.dataset.delivery = window.parent === window ? "standalone" : "embedded";

const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");

let hostTheme: "light" | "dark" | undefined;

const syncTheme = () => {
  document.documentElement.dataset.mode = hostTheme ?? (systemTheme.matches ? "dark" : "light");
};

syncTheme();

systemTheme.addEventListener("change", syncTheme);

const container = document.getElementById("root");

if (!container) {
  throw new Error("Task view container is missing.");
}

const root = createRoot(container);

const render = (context: Option.Option<Input<"open_view">>, client: OperationClient) => {
  if (Option.isNone(context)) {
    root.render(
      <TaskFrame>
        <ErrorState message="Open a valid task view from your agent or CLI." />
      </TaskFrame>,
    );

    return;
  }

  root.render(<TaskView {...context.value} client={client} />);
};

const decodeContext = Schema.decodeUnknownOption(operations.open_view.input);

if (window.parent === window) {
  const sdk = createClient({ url: location.origin });
  render(decodeContext(Object.fromEntries(new URL(location.href).searchParams)), {
    call: (name, input) => Effect.runPromise(sdk.call(name, input)),
    upload: (slug, file, key, options) =>
      Effect.runPromise(sdk.upload(slug, file, resolveMediaType(file), key, options)),
  });
} else {
  root.render(
    <TaskFrame>
      <LoadingState />
    </TaskFrame>,
  );
  const app = new App({ name: "Podstead task", version: ui.version }, {});
  app.onhostcontextchanged = (context) => {
    if (context.theme) {
      hostTheme = context.theme;
    }

    syncTheme();
  };

  const transport = mcpTransport(app);

  const client: OperationClient = {
    call: (name, input) => Effect.runPromise(call(name, input).pipe(Effect.provide(transport))),
    openLink: async (url) => {
      try {
        const result = await app.openLink({ url });

        if (result.isError) {
          throw new Error("Host declined the link");
        }
      } catch {
        throw new Error(`This host could not open the link. Open it in your browser: ${url}`);
      }
    },
    result: async (value) => {
      await app.updateModelContext({ content: [{ type: "text", text: JSON.stringify(value) }] });
    },
    upload: (slug, file, key, options) =>
      Effect.runPromise(
        upload(slug, file, resolveMediaType(file), key, options).pipe(Effect.provide(transport)),
      ),
  };

  let state: HostState = { kind: "connecting" };

  const send = (event: HostEvent) => {
    const next = hostTransition(state, event);

    if (next === state) {
      return;
    }

    state = next;

    switch (state.kind) {
      case "connecting":
      case "waiting":
        root.render(
          <TaskFrame>
            <LoadingState />
          </TaskFrame>,
        );
        break;
      case "ready":
        render(Option.some(state.context), client);
        break;
      case "invalid-context":
        render(Option.none(), client);
        break;
      case "failed":
        root.render(
          <TaskFrame>
            <ErrorState message="This host does not support task views. Open the authenticated browser URL returned with this tool." />
          </TaskFrame>,
        );
        break;
    }
  };

  app.ontoolresult = (response) => {
    const envelope = Schema.decodeUnknownOption(
      Schema.Struct({ result: Schema.Struct({ context: Schema.Json }) }),
    )(response.structuredContent);

    const context = Option.isSome(envelope)
      ? decodeContext(envelope.value.result.context)
      : Option.none();

    send(
      Option.isSome(context)
        ? { type: "context-received", context: context.value }
        : { type: "invalid-context" },
    );
  };

  try {
    await app.connect();
    send({ type: "connected" });
    hostTheme = app.getHostContext()?.theme;
    syncTheme();
  } catch {
    send({ type: "connection-failed" });
  }
}
