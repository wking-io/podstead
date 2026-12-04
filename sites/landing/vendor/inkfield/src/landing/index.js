import { createAgentComposition } from "../engine/agent-composition.js";
import { agentLayout } from "../art/agent-display-lettering.js";
import { resolveSettings } from "../engine/renderer.js";

export { createEyeMotion, RESTING_EYES } from "../engine/eye-motion.js";

export * from "./artwork.js";

export function createLandingAgent(canvas, input, { ink = input.ink, boilAmount = 1 } = {}) {
  const settings = resolveSettings(input);

  return createAgentComposition(canvas, agentLayout, {
    scale: 0.65,
    ink,
    grain: settings.grain,
    boilAmount,
    settings,
  });
}

export { renderCloud } from "./cloud.js";

export {
  paintDryTexture,
  retracePencilLine,
  REAPER_CANVAS_WIDTH,
  REAPER_LINE_WIDTH,
} from "./pencil.js";
