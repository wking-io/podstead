import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Effect, Option } from "effect";
import {
  TaskFrame,
  ResourceHeader,
  ErrorState,
  TaskStatus,
  UploadControl,
  UploadProgress,
} from "../../../packages/ui/src/index";
import type { UploadProgressEvent } from "../../../packages/ui/src/upload-attempt";
import { normalizeMediaType } from "../../../packages/contracts/src/index";
import { createClient } from "../../../packages/sdk/src/index";
import { acceptFor, attachUpload, parseUploadLink } from "./upload-link";
import type { UploadLink } from "./upload-link";
import "../../../packages/ui/src/style.css";

const theme = window.matchMedia("(prefers-color-scheme: dark)");

const syncTheme = () => {
  document.documentElement.dataset.mode = theme.matches ? "dark" : "light";
};

syncTheme();

theme.addEventListener("change", syncTheme);

const sdk = createClient({ url: location.origin });

const call: Parameters<typeof attachUpload>[2] = (name, input) =>
  Effect.runPromise(sdk.call(name, input));

type Phase =
  | { kind: "choosing" }
  | { kind: "uploading"; progress: UploadProgressEvent | null }
  | { kind: "done"; name: string }
  | { kind: "failed"; message: string };

function UploadPage({ link }: { link: UploadLink }) {
  const [phase, setPhase] = useState<Phase>({ kind: "choosing" });

  const send = async (file: File) => {
    const type = normalizeMediaType(file.type, file.name);

    if (!type) {
      setPhase({
        kind: "failed",
        message:
          link.target === "cover" ? "Choose a PNG or JPEG image." : "Choose an MP3 or M4A file.",
      });

      return;
    }

    setPhase({ kind: "uploading", progress: null });

    try {
      const asset = await Effect.runPromise(
        sdk.upload(link.slug, file, type, crypto.randomUUID(), {
          onProgress: (progress) => setPhase({ kind: "uploading", progress }),
        }),
      );

      await attachUpload(link, asset, call, crypto.randomUUID());
      setPhase({ kind: "done", name: file.name });
    } catch (error) {
      setPhase({
        kind: "failed",
        message: error instanceof Error ? error.message : "Upload failed. Try again.",
      });
    }
  };

  return (
    <TaskFrame>
      <ResourceHeader
        title={link.target === "cover" ? "Upload artwork" : "Upload episode audio"}
        subtitle={link.slug}
      />
      {phase.kind === "done" ? (
        <TaskStatus
          tone="success"
          message={`${phase.name} is saved to your draft. Go back to your agent.`}
        />
      ) : (
        <UploadControl
          label={link.target === "cover" ? "Square artwork" : "Finished audio"}
          accept={acceptFor(link.target)}
          disabled={phase.kind === "uploading"}
          onFile={(file) => void send(file)}
        />
      )}
      {phase.kind === "uploading" && <UploadProgress busy progress={phase.progress} />}
      {phase.kind === "failed" && <ErrorState message={phase.message} />}
    </TaskFrame>
  );
}

const container = document.getElementById("root");

if (!container) {
  throw new Error("Upload container is missing.");
}

const link = parseUploadLink(location.search);

createRoot(container).render(
  Option.isSome(link) ? (
    <UploadPage link={link.value} />
  ) : (
    <TaskFrame>
      <ErrorState message="This upload link is incomplete. Ask your agent for a new one." />
    </TaskFrame>
  ),
);
