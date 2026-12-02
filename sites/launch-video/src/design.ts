import { interpolate, spring } from "remotion";

export const colors = {
  pink: "#FF4ECF",
  yellow: "#FFF521",
  cyan: "#44D3FF",
  green: "#02A52E",
  dark: "#1E1E1E",
  ink: "#A60079",
};

export const ease = (frame: number, start: number, end: number, from = 0, to = 1) =>
  interpolate(frame, [start, end], [from, to], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

export const pop = (frame: number, delay = 0, damping = 14) =>
  spring({ fps: 30, frame: frame - delay, config: { damping, stiffness: 190, mass: 0.7 } });

export const beatFrame = (frame: number) => Math.floor(frame / 5) % 3;
