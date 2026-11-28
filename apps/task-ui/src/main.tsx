import React from "react";
import { createRoot } from "react-dom/client";
import { Effect, Option, Schema } from "effect";
import { App } from "@modelcontextprotocol/ext-apps";
import {
  TaskView,
  TaskFrame,
  ErrorState,
  LoadingState,
  type OperationClient,
} from "../../../packages/ui/src/index";
import {
  DomainError,
  ErrorCode,
  MediaType,
  Asset,
  operations,
  type Input,
} from "../../../packages/contracts/src/index";
import {
  createClient,
  outputs,
  type EncodedInput,
  type Operation,
  type Output,
} from "../../../packages/sdk/src/index";
import "../../../packages/ui/src/style.css";

const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");

let hostTheme: "light" | "dark" | undefined;

const syncTheme = () => {
  document.documentElement.dataset.mode = hostTheme ?? (systemTheme.matches ? "dark" : "light");
};

syncTheme();

systemTheme.addEventListener("change", syncTheme);

const root = createRoot(document.getElementById("root")!);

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
    upload: (slug, file, key) =>
      Effect.runPromise(
        sdk.upload(slug, file, Schema.decodeUnknownSync(MediaType)(file.type), key),
      ),
  });
} else {
  root.render(
    <TaskFrame>
      <LoadingState />
    </TaskFrame>,
  );
  const app = new App({ name: "R2cast task", version: "0.2.0" }, {});
  app.onhostcontextchanged = (context) => {
    if (context.theme) hostTheme = context.theme;
    syncTheme();
  };

  const call = async <K extends Operation>(name: K, input: EncodedInput<K>): Promise<Output<K>> => {
    const response = await app.callServerTool({ name, arguments: input });

    if (response.isError) {
      const details = Schema.decodeUnknownSync(
        Schema.Struct({ error: Schema.optionalKey(Schema.Json) }),
      )(response.structuredContent ?? {});

      const decoded = Schema.decodeUnknownOption(
        Schema.Struct({ code: ErrorCode, message: Schema.String, retryable: Schema.Boolean }),
      )(details.error);

      if (Option.isSome(decoded)) throw new DomainError(decoded.value);
      throw new Error(
        response.content.flatMap((c) => (c.type === "text" ? [c.text] : [])).join(" "),
      );
    }

    const envelope = Schema.decodeUnknownSync(Schema.Struct({ result: Schema.Json }))(
      response.structuredContent,
    );

    // SAFETY: the operation key selects the matching output schema; TypeScript cannot retain that correlation for generic K.
    return Schema.decodeUnknownSync(outputs[name])(envelope.result) as Output<K>;
  };

  const client: OperationClient = {
    call,
    openLink: async (url) => {
      try {
        const result = await app.openLink({ url });

        if (result.isError) throw new Error("Host declined the link");
      } catch {
        throw new Error(`This host could not open the link. Open it in your browser: ${url}`);
      }
    },
    result: async (value) => {
      await app.updateModelContext({ content: [{ type: "text", text: JSON.stringify(value) }] });
    },
    upload: async (slug, file, key) => {
      const session = await call("prepare_upload", {
        slug,
        type: Schema.decodeUnknownSync(MediaType)(file.type),
        bytes: file.size,
        idempotencyKey: key,
      });

      const parts = [...session.parts];

      for (let offset = 0, part = 1; offset < file.size; offset += session.partBytes, part++) {
        if (parts.some((p) => p.partNumber === part)) continue;

        const response = await fetch(`${session.partUrl}&part=${part}`, {
          method: "PUT",
          body: file.slice(offset, offset + session.partBytes),
          credentials: "omit",
          redirect: "error",
        });

        if (!response.ok) throw new Error("Upload failed. Retry with the same file.");
        parts.push(
          Schema.decodeUnknownSync(
            Schema.Struct({ partNumber: Schema.Number, etag: Schema.String }),
          )(await response.json()),
        );
      }

      const response = await fetch(session.completeUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parts.sort((a, b) => a.partNumber - b.partNumber)),
        credentials: "omit",
        redirect: "error",
      });

      if (!response.ok) throw new Error("Upload completion failed.");

      return Schema.decodeUnknownSync(Asset)(await response.json());
    },
  };

  app.ontoolresult = (response) => {
    const envelope = Schema.decodeUnknownOption(
      Schema.Struct({ result: Schema.Struct({ context: Schema.Json }) }),
    )(response.structuredContent);

    if (Option.isSome(envelope)) render(decodeContext(envelope.value.result.context), client);
  };

  app
    .connect()
    .then(() => {
      hostTheme = app.getHostContext()?.theme;
      syncTheme();
    })
    .catch(() =>
      root.render(
        <TaskFrame>
          <ErrorState message="This host does not support task views. Open the authenticated browser URL returned with this tool." />
        </TaskFrame>,
      ),
    );
}
