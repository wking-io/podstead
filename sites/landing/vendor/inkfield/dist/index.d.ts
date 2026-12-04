export type Tool = "carbon" | "wax" | "graphite" | "chisel";
export type Paper = "transparent" | "ivory" | "white" | "grey";
export type Settings = {
  tool: Tool;
  seed: string;
  width: number;
  pressure: number;
  grain: number;
  textureScale: number;
  wobble: number;
  ink: string;
  paper: Paper;
};
export const BRUSHES: Record<Tool, { name: string; note: string }>;
export const PAPERS: Record<Paper, string | null>;
export function renderReaper(
  canvas: HTMLCanvasElement,
  settings: Settings,
  options?: {
    scale?: number;
    paper?: Paper;
    boilFrame?: number;
    boilAmount?: number;
    motionFrame?: number;
    slashProgress?: number;
  },
): { marks: number; width: number; height: number; ms: number; seed: string };

export const renderSink: typeof renderReaper;
export const renderRunningSink: typeof renderReaper;
export const renderReaperSlash: typeof renderReaper;

export type EyePose = { blink: number; gazeX: number; gazeY: number };
export const RESTING_EYES: Readonly<EyePose>;
export function createEyeMotion(options?: { seed?: string; start?: number }): {
  reset(time: number): void;
  sample(time: number): { pose: EyePose; active: boolean; nextAt: number };
};
export function createLandingAgent(
  canvas: HTMLCanvasElement,
  settings: Settings,
  options?: { ink?: string; boilAmount?: number },
): {
  render(
    yaw?: number,
    pitch?: number,
    eyes?: EyePose,
    boilFrame?: number,
  ): {
    silhouette: HTMLCanvasElement;
    foreground: HTMLCanvasElement;
    text: HTMLCanvasElement;
  };
  setInk(ink: string): void;
  readonly cachedTextFrames: number;
};

export const renderCloud: typeof renderReaper;

export const renderGithubIcon: typeof renderReaper;
export const renderDocsIcon: typeof renderReaper;
export const renderSourceLabel: typeof renderReaper;
export const renderDocsLabel: typeof renderReaper;

export const renderFooterCopyright: typeof renderReaper;
export const renderFooterDivider: typeof renderReaper;
export const renderPencilToggleFill: typeof renderReaper;

export const REAPER_CANVAS_WIDTH: number;
export const REAPER_LINE_WIDTH: number;
export function retracePencilLine(
  points: Array<[number, number, number]>,
  id: string,
  settings: Settings,
  frame: number,
  amount: number,
): Array<[number, number, number]>;
export function paintDryTexture(
  canvas: HTMLCanvasElement,
  options: Pick<Settings, "grain" | "textureScale" | "seed" | "pressure"> & { scale: number },
): void;
