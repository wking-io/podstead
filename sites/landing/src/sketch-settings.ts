import type { Settings } from "@podstead/inkfield";

export function defaultBoil() {
  return { enabled: true, amount: 0.7, fps: 6 };
}

export type LineBoil = ReturnType<typeof defaultBoil>;

export function defaultRecipe() {
  return {
    settings: {
      tool: "carbon",
      seed: "REAPER-028",
      width: 1,
      pressure: 1,
      wobble: 1.2,
      grain: 1.5,
      textureScale: 3.4,
      ink: "#A60079",
      paper: "ivory",
    } satisfies Settings,
    boil: defaultBoil(),
  };
}
