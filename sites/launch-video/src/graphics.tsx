import type { CSSProperties } from "react";
import { Img, staticFile } from "remotion";
import { colors, pop } from "./design";
import { wordmarkLayers } from "./wordmark-data";

type TypeProps = {
  children: string;
  width: number;
  size: number;
  fill?: string;
  depth?: string;
  outline?: boolean;
  style?: CSSProperties;
};

export const DisplayType = ({
  children,
  width,
  size,
  fill = colors.yellow,
  depth = colors.cyan,
  outline = true,
  style,
}: TypeProps) => (
  <svg
    width={width}
    height={size * 1.27}
    viewBox={`0 0 ${width} ${size * 1.27}`}
    style={{ overflow: "visible", display: "block", ...style }}
  >
    {outline
      ? [18, 12, 6].map((offset) => (
          <text
            key={offset}
            x={10 + offset}
            y={size + offset}
            textLength={width - 32}
            lengthAdjust="spacingAndGlyphs"
            fontSize={size}
            fontWeight={700}
            fill={depth}
            stroke={colors.dark}
            strokeWidth={7}
            strokeLinejoin="round"
            paintOrder="stroke"
          >
            {children}
          </text>
        ))
      : null}
    <text
      x={10}
      y={size}
      textLength={width - 32}
      lengthAdjust="spacingAndGlyphs"
      fontSize={size}
      fontWeight={700}
      fill={fill}
      stroke={outline ? colors.dark : "none"}
      strokeWidth={7}
      strokeLinejoin="round"
      paintOrder="stroke"
    >
      {children}
    </text>
  </svg>
);

export const Label = ({ children, style }: { children: string; style?: CSSProperties }) => (
  <div style={{ fontSize: 42, letterSpacing: -1.6, fontWeight: 700, color: colors.dark, ...style }}>
    {children}
  </div>
);

export const Burst = ({
  frame,
  color = colors.ink,
  style,
}: {
  frame: number;
  color?: string;
  style?: CSSProperties;
}) => (
  <svg
    viewBox="0 0 200 200"
    style={{
      position: "absolute",
      width: 150,
      height: 150,
      transform: `rotate(${(Math.floor(frame / 5) % 2) * 5}deg)`,
      ...style,
    }}
  >
    <path
      d="M101 9 116 72 169 30 143 85 194 104 143 119 170 174 115 142 99 195 84 139 25 169 57 118 7 99 64 84 34 28 85 63Z"
      fill={color}
    />
  </svg>
);

export const Wordmark = ({
  frame,
  width,
  style,
}: {
  frame: number;
  width: number;
  style?: CSSProperties;
}) => (
  <div style={{ position: "relative", width, height: (width * 272) / 879, ...style }}>
    {wordmarkLayers.map((layer, index) => {
      const letter = 7 - Math.floor(index / 2);

      const entry = pop(frame, letter * 2, 13);

      return (
        <Img
          key={layer.file}
          src={staticFile(`site/themes/original/${layer.file}.svg`)}
          style={{
            position: "absolute",
            left: `${(layer.x / 879) * 100}%`,
            top: `${(layer.y / 272) * 100}%`,
            width: `${(layer.width / 879) * 100}%`,
            height: `${(layer.height / 272) * 100}%`,
            opacity: Math.min(1, entry * 3),
            transform: `translateY(${(1 - entry) * 330}px) rotate(${(1 - entry) * (letter % 2 === 0 ? -18 : 18)}deg)`,
          }}
        />
      );
    })}
  </div>
);
