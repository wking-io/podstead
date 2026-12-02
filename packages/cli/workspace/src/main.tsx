import { createRoot } from "react-dom/client";
import { Effect, Option, Schema } from "effect";
import { createClient, operations } from "@podstead/sdk";
import { TaskView, TaskFrame, EmptyState, ResourceHeader } from "@podstead/ui";
import type { OperationClient } from "@podstead/ui";
import "@podstead/ui/style.css";

const theme = window.matchMedia("(prefers-color-scheme: dark)");

const syncTheme = () => {
  document.documentElement.dataset.mode = theme.matches ? "dark" : "light";
};

syncTheme();

theme.addEventListener("change", syncTheme);

const container = document.getElementById("root");

if (!container) {
  throw new Error("Task view container is missing.");
}

const sdk = createClient({ url: location.origin });

const client: OperationClient = {
  call: (name, input) => Effect.runPromise(sdk.call(name, input)),
};

const context = Schema.decodeUnknownOption(operations.open_view.input)(
  Object.fromEntries(new URL(location.href).searchParams),
);

createRoot(container).render(
  Option.isSome(context) ? (
    <TaskView {...context.value} client={client} />
  ) : (
    <TaskFrame>
      <ResourceHeader title="Open a task" application="Podstead" />
      <EmptyState message="Ask your agent to open a podcast task." />
    </TaskFrame>
  ),
);
