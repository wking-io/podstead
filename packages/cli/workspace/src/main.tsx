import { createRoot } from "react-dom/client";
import { createClient } from "@podstead/sdk";
import { TaskFrame, EmptyState, ResourceHeader } from "@podstead/ui";
import "@podstead/ui/style.css";

const theme = window.matchMedia("(prefers-color-scheme: dark)");

const syncTheme = () => {
  document.documentElement.dataset.mode = theme.matches ? "dark" : "light";
};

syncTheme();

theme.addEventListener("change", syncTheme);

const container = document.getElementById("root");

if (!container) {
  throw new Error("View container is missing.");
}

export const sdk = createClient({ url: location.origin });

createRoot(container).render(
  <TaskFrame>
    <ResourceHeader title="Nothing to show yet" application="Podstead" />
    <EmptyState message="Ask your agent to show you something." />
  </TaskFrame>,
);
