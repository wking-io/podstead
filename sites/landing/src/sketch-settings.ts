import { z } from "zod";

export function defaultBoil() {
  return { enabled: true, amount: 0.7, fps: 6 };
}

const lineBoil = z.object({
  enabled: z.boolean(),
  amount: z.number().min(0).max(2.5),
  fps: z.number().int().min(2).max(12),
});

export const sketchSettings = z.object({
  tool: z.enum(["carbon", "wax", "graphite", "chisel"]),
  seed: z.string().trim().min(1).max(60),
  width: z.number().min(0.4).max(2.2),
  pressure: z.number().min(0.4).max(1.6),
  wobble: z.number().min(0).max(1.8),
  grain: z.number().min(0).max(1.5),
  textureScale: z.number().min(0.5).max(6).default(3),
  ink: z.string().regex(/^#[\da-f]{6}$/i),
  paper: z.enum(["transparent", "ivory", "white", "grey"]),
});

export const sketchRecipe = z.object({
  format: z.literal("inkfield-recipe"),
  version: z.literal(1),
  engine: z.literal("0.1.0"),
  scene: z.literal("reaper"),
  settings: sketchSettings,
  boil: lineBoil.default(defaultBoil),
  followTheme: z.boolean().default(true),
  transparent: z.boolean().default(true),
  scale: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(2),
});

export type SketchRecipe = z.infer<typeof sketchRecipe>;

export function defaultRecipe(): SketchRecipe {
  return {
    format: "inkfield-recipe",
    version: 1,
    engine: "0.1.0",
    scene: "reaper",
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
    },
    boil: defaultBoil(),
    followTheme: true,
    transparent: true,
    scale: 2,
  };
}

export function restoreRecipe(): SketchRecipe {
  try {
    const saved = localStorage.getItem("podstead:sketch");
    const result = sketchRecipe.safeParse(saved ? JSON.parse(saved) : null);

    return result.success ? result.data : defaultRecipe();
  } catch {
    return defaultRecipe();
  }
}

export function persistRecipe(recipe: SketchRecipe) {
  try {
    localStorage.setItem("podstead:sketch", JSON.stringify(recipe));
  } catch {
    return;
  }
}
