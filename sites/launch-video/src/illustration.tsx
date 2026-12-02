import { useLayoutEffect, useRef } from "react";
import type { CSSProperties } from "react";
import {
  createLandingAgent,
  renderCloud,
  renderReaper,
  renderReaperSlash,
  renderRunningSink,
} from "@podstead/inkfield";
import type { Settings } from "@podstead/inkfield";
import { beatFrame, colors } from "./design";

export type Drawing = "reaper" | "cloud" | "sink" | "agent";

const settings: Settings = {
  tool: "carbon",
  seed: "REAPER-028",
  width: 1,
  pressure: 1,
  wobble: 1.2,
  grain: 1.5,
  textureScale: 3.4,
  ink: colors.ink,
  paper: "ivory",
};

const drawings = new Map<string, HTMLCanvasElement>();

const artworkFrame = (
  kind: Exclude<Drawing, "agent">,
  frame: number,
  ink: string,
  slash: number,
) => {
  const boilFrame = beatFrame(frame);

  const motionFrame = kind === "sink" ? Math.floor(frame / 3) % 12 : 0;

  const slashProgress = Math.round(slash * 15) / 15;

  const key = [kind, boilFrame, motionFrame, slashProgress, ink].join(":");

  const cached = drawings.get(key);

  if (cached) {
    return cached;
  }

  const canvas = document.createElement("canvas");

  const renderer =
    kind === "cloud"
      ? renderCloud
      : kind === "sink"
        ? renderRunningSink
        : slash > 0
          ? renderReaperSlash
          : renderReaper;

  renderer(
    canvas,
    { ...settings, ink },
    { scale: 1, paper: "transparent", boilFrame, boilAmount: 0.7, motionFrame, slashProgress },
  );
  drawings.set(key, canvas);

  return canvas;
};

type IllustrationProps = {
  kind: Drawing;
  frame: number;
  ink?: string;
  slash?: number;
  style?: CSSProperties;
};

export const Illustration = ({
  kind,
  frame,
  ink = colors.ink,
  slash = 0,
  style,
}: IllustrationProps) => {
  const canvas = useRef<HTMLCanvasElement>(null);

  const agent = useRef<ReturnType<typeof createLandingAgent> | null>(null);

  useLayoutEffect(() => {
    const target = canvas.current;

    if (!target) {
      return;
    }

    if (kind === "agent") {
      agent.current ??= createLandingAgent(target, settings, { ink, boilAmount: 0.7 });
      agent.current.setInk(ink);
      agent.current.render(
        24 + Math.sin(frame / 21) * 18,
        -12 + Math.sin(frame / 33) * 7,
        { blink: frame % 88 > 83 ? 0.9 : 0, gazeX: Math.sin(frame / 24) * 0.35, gazeY: 0.05 },
        beatFrame(frame),
      );

      return;
    }

    const source = artworkFrame(kind, frame, ink, slash);

    target.width = source.width;
    target.height = source.height;
    target.getContext("2d")?.drawImage(source, 0, 0);
  }, [kind, frame, ink, slash]);

  return (
    <canvas ref={canvas} style={{ display: "block", width: "100%", height: "auto", ...style }} />
  );
};
