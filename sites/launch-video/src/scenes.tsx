import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { colors, ease, pop } from "./design";
import { Burst, DisplayType, Label, Wordmark } from "./graphics";
import { Illustration } from "./illustration";

const SlashScene = () => {
  const frame = useCurrentFrame();

  const vertical = useVideoConfig().width < 1200;

  const heading = vertical
    ? { x: 80, y: 120, width: 930, size: 230 }
    : { x: 790, y: 95, width: 1040, size: 245 };

  const artwork = vertical ? { x: 130, y: 690, width: 690 } : { x: 25, y: 85, width: 710 };

  const split = ease(frame, 62, 82);

  const sweep = ease(frame, 52, 80);

  const bill = (
    <div
      style={{
        width: vertical ? 890 : 1160,
        padding: "24px 18px 30px",
        background: colors.yellow,
        border: `6px solid ${colors.dark}`,
        boxShadow: `16px 16px 0 ${colors.dark}`,
      }}
    >
      <DisplayType
        width={vertical ? 850 : 1120}
        size={vertical ? 130 : 160}
        fill={colors.dark}
        outline={false}
      >
        HOSTING BILL
      </DisplayType>
    </div>
  );

  return (
    <AbsoluteFill style={{ background: colors.pink, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          left: heading.x,
          top: heading.y,
          transform: `rotate(-4deg) scale(${pop(frame)})`,
        }}
      >
        <DisplayType width={heading.width} size={heading.size}>
          SLASH
        </DisplayType>
        <Label style={{ margin: "10px 0 0 24px", fontSize: vertical ? 65 : 66 }}>
          YOUR PODCAST
        </Label>
      </div>
      <div
        style={{
          position: "absolute",
          width: artwork.width,
          left: artwork.x,
          top: artwork.y,
          transform: `translateY(${(1 - pop(frame, 3)) * 300}px) rotate(${-7 + Math.sin(frame / 20) * 1.5}deg)`,
        }}
      >
        <Illustration kind="reaper" frame={frame} slash={sweep} />
      </div>
      {[0, 1].map((half) => (
        <div
          key={half}
          style={{
            position: "absolute",
            left: vertical ? 80 : 720,
            top: vertical ? 490 : 540,
            clipPath:
              half === 0
                ? "polygon(-15% -40%,115% -40%,115% 22%,-15% 83%)"
                : "polygon(-15% 83%,115% 22%,115% 160%,-15% 160%)",
            transform: `translate(${split * (half === 0 ? 110 : -90)}px,${split * (half === 0 ? -110 : 230)}px) rotate(${-4 + split * (half === 0 ? 8 : -9)}deg) scale(${pop(frame, 10)})`,
            opacity: 1 - ease(frame, 79, 90),
          }}
        >
          {bill}
        </div>
      ))}
      <svg
        width="1920"
        height="1080"
        viewBox="0 0 1920 1080"
        style={{
          position: "absolute",
          top: 0,
          left: vertical ? -350 : 0,
          opacity: ease(frame, 53, 57) * (1 - ease(frame, 77, 87)),
          transform: `scaleX(${ease(frame, 53, 66)})`,
          transformOrigin: "20% 60%",
        }}
      >
        <path
          d="M235 810 C470 569 1400 358 1895 386 C1450 390 690 640 235 810Z"
          fill={colors.pink}
          stroke={colors.ink}
          strokeWidth="9"
          strokeLinejoin="round"
        />
      </svg>
      <Burst
        frame={frame}
        style={{ left: vertical ? 805 : 1670, top: vertical ? 1470 : 790, width: 130 }}
      />
    </AbsoluteFill>
  );
};

const NothingScene = () => {
  const frame = useCurrentFrame();

  const vertical = useVideoConfig().width < 1200;

  const echo = vertical ? { y: 470, width: 1700, size: 480 } : { y: 115, width: 2450, size: 530 };

  const title = vertical
    ? { x: 48, y: 640, width: 980, size: 420 }
    : { x: 65, y: 320, width: 1760, size: 330 };

  const slam = pop(frame, 2, 11);

  return (
    <AbsoluteFill style={{ background: colors.yellow, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          left: -250,
          top: echo.y,
          transform: "rotate(-9deg)",
          opacity: 0.12,
        }}
      >
        <DisplayType width={echo.width} size={echo.size} fill={colors.ink} outline={false}>
          NOTHING.
        </DisplayType>
      </div>
      <div
        style={{
          position: "absolute",
          left: vertical ? 76 : 112,
          top: vertical ? 540 : 165,
          transform: `translateY(${(1 - pop(frame)) * 200}px)`,
        }}
      >
        <Label style={{ fontSize: 80 }}>TO</Label>
      </div>
      <div
        style={{
          position: "absolute",
          left: title.x,
          top: title.y,
          transform: `rotate(-5deg) scale(${1.3 - slam * 0.3})`,
          opacity: Math.min(1, slam * 4),
        }}
      >
        <DisplayType width={title.width} size={title.size} fill={colors.pink} depth={colors.cyan}>
          NOTHING.
        </DisplayType>
      </div>
      <Burst
        frame={frame}
        style={{
          left: vertical ? 760 : 1560,
          top: vertical ? 1320 : 135,
          width: 200,
          height: 200,
          transform: `rotate(${frame * 1.5}deg) scale(${pop(frame, 8)})`,
        }}
      />
      <svg
        viewBox="0 0 500 100"
        style={{
          position: "absolute",
          width: vertical ? 750 : 1320,
          top: vertical ? 1150 : 810,
          left: vertical ? 150 : 330,
          transform: "rotate(-4deg)",
        }}
      >
        <path
          d="M15 65 Q190 5 480 27 M50 88 Q280 40 451 51"
          fill="none"
          stroke={colors.ink}
          strokeWidth="8"
          strokeLinecap="round"
          pathLength="1"
          strokeDasharray="1"
          strokeDashoffset={1 - ease(frame, 10, 23)}
        />
      </svg>
    </AbsoluteFill>
  );
};

const ControlScene = () => {
  const frame = useCurrentFrame();

  const vertical = useVideoConfig().width < 1200;

  const title = vertical
    ? { x: 60, y: 130, width: 920, size: 200, controlWidth: 920, controlSize: 180 }
    : { x: 100, y: 135, width: 980, size: 232, controlWidth: 990, controlSize: 205 };

  return (
    <AbsoluteFill style={{ background: colors.cyan, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: title.x, top: title.y }}>
        <Label
          style={{
            fontSize: vertical ? 55 : 48,
            transform: `translateX(${(1 - pop(frame)) * -800}px)`,
          }}
        >
          AND HAVE
        </Label>
        <div style={{ transform: `translateX(${(1 - pop(frame, 3)) * -1100}px) rotate(-3deg)` }}>
          <DisplayType width={title.width} size={title.size}>
            FULL
          </DisplayType>
        </div>
        <div
          style={{
            marginTop: -18,
            transform: `translateX(${(1 - pop(frame, 7)) * 1600}px) rotate(-3deg)`,
          }}
        >
          <DisplayType
            width={title.controlWidth}
            size={title.controlSize}
            fill={colors.pink}
            depth={colors.yellow}
          >
            CONTROL
          </DisplayType>
        </div>
        <Label
          style={{
            marginTop: 36,
            fontSize: vertical ? 53 : 51,
            transform: `translateY(${(1 - pop(frame, 12)) * 500}px)`,
          }}
        >
          OVER YOUR CONTENT.
        </Label>
      </div>
      <div
        style={{
          position: "absolute",
          left: vertical ? 150 : 1140,
          top: vertical ? 910 : 100,
          width: vertical ? 760 : 670,
          transform: `translateY(${(1 - pop(frame, 5)) * 950 + Math.sin(frame / 10) * 9}px) rotate(${8 + Math.sin(frame / 18) * 3}deg)`,
        }}
      >
        <Illustration kind="cloud" frame={frame} />
      </div>
      <Burst
        frame={frame}
        style={{ left: vertical ? 70 : 1010, top: vertical ? 1490 : 800, width: 100, height: 100 }}
      />
    </AbsoluteFill>
  );
};

const AgentScene = () => {
  const frame = useCurrentFrame();

  const vertical = useVideoConfig().width < 1200;

  const artwork = vertical ? { x: 110, y: 100, width: 850 } : { x: 35, y: 50, width: 880 };

  return (
    <AbsoluteFill style={{ background: colors.pink, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          left: artwork.x,
          top: artwork.y,
          width: artwork.width,
          transform: `translateX(${(1 - pop(frame)) * -1100}px) rotate(-8deg)`,
        }}
      >
        <Illustration kind="agent" frame={frame + 30} />
      </div>
      <div
        style={{
          position: "absolute",
          left: vertical ? 65 : 960,
          top: vertical ? 1070 : 240,
          transform: `translateY(${(1 - pop(frame, 5)) * 900}px)`,
        }}
      >
        <Label style={{ fontSize: vertical ? 49 : 44 }}>THE AGENT-FIRST</Label>
        <DisplayType width={vertical ? 940 : 870} size={vertical ? 195 : 180}>
          PODCAST
        </DisplayType>
        <DisplayType
          width={vertical ? 940 : 870}
          size={vertical ? 180 : 170}
          fill={colors.cyan}
          depth={colors.yellow}
        >
          PLATFORM
        </DisplayType>
      </div>
      <Burst
        frame={frame}
        style={{
          left: vertical ? 850 : 1620,
          top: vertical ? 900 : 120,
          width: 120,
          height: 120,
          transform: `rotate(${frame * 2}deg)`,
        }}
      />
    </AbsoluteFill>
  );
};

const HostingScene = () => {
  const frame = useCurrentFrame();

  const vertical = useVideoConfig().width < 1200;

  return (
    <AbsoluteFill style={{ background: colors.yellow, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          left: vertical ? 80 : 60,
          top: vertical ? 110 : 90,
          width: vertical ? 840 : 820,
          transform: `translateY(${(1 - pop(frame)) * 1200}px) rotate(-5deg)`,
        }}
      >
        <Illustration kind="sink" frame={frame} />
      </div>
      <div
        style={{
          position: "absolute",
          left: vertical ? 75 : 970,
          top: vertical ? 1100 : 240,
          transform: `translateX(${(1 - pop(frame, 4)) * 1500}px)`,
        }}
      >
        <Label style={{ fontSize: 50 }}>BUILT TO BE</Label>
        <DisplayType
          width={vertical ? 930 : 860}
          size={vertical ? 166 : 160}
          fill={colors.pink}
          depth={colors.cyan}
        >
          SELF-HOSTED
        </DisplayType>
        <Label style={{ marginTop: 16, fontSize: 50 }}>ON</Label>
        <DisplayType
          width={vertical ? 930 : 860}
          size={vertical ? 165 : 155}
          fill={colors.cyan}
          depth={colors.pink}
        >
          CLOUDFLARE.
        </DisplayType>
      </div>
      <svg
        viewBox="0 0 1920 1200"
        preserveAspectRatio="none"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "110%",
          transform: `translateY(${ease(frame, 76, 90, 120, -10)}%)`,
        }}
      >
        <path
          d="M-50 150 Q240 -10 530 120 T1110 105 T1990 70 L1990 1300 -50 1300Z"
          fill={colors.pink}
          stroke={colors.ink}
          strokeWidth="9"
        />
      </svg>
    </AbsoluteFill>
  );
};

const EndScene = () => {
  const frame = useCurrentFrame();

  const vertical = useVideoConfig().width < 1200;

  const cast = vertical
    ? ([
        { kind: "agent", x: 70, y: 130, w: 400, rotation: -12 },
        { kind: "sink", x: 650, y: 170, w: 370, rotation: 8 },
        { kind: "reaper", x: 40, y: 1210, w: 390, rotation: -8 },
        { kind: "cloud", x: 635, y: 1240, w: 390, rotation: 11 },
      ] as const)
    : ([
        { kind: "agent", x: 85, y: 35, w: 400, rotation: -12 },
        { kind: "sink", x: 1485, y: 25, w: 375, rotation: 8 },
        { kind: "reaper", x: 125, y: 585, w: 330, rotation: -8 },
        { kind: "cloud", x: 1450, y: 595, w: 370, rotation: 11 },
      ] as const);

  return (
    <AbsoluteFill style={{ background: colors.pink, overflow: "hidden" }}>
      {cast.map((item, index) => (
        <div
          key={item.kind}
          style={{
            position: "absolute",
            left: item.x,
            top: item.y,
            width: item.w,
            transform: `scale(${pop(frame, 9 + index * 3)}) rotate(${item.rotation + Math.sin(frame / 20 + index) * 2}deg)`,
          }}
        >
          <Illustration kind={item.kind} frame={frame + index * 12} />
        </div>
      ))}
      <div
        style={{
          position: "absolute",
          top: vertical ? 740 : 370,
          left: vertical ? 45 : 260,
          transform: `rotate(-3deg) scale(${1 + ease(frame, 30, 90) * 0.025})`,
        }}
      >
        <Wordmark frame={frame} width={vertical ? 990 : 1400} />
      </div>
    </AbsoluteFill>
  );
};

export const scenes = [
  { start: 0, duration: 90, Component: SlashScene },
  { start: 90, duration: 75, Component: NothingScene },
  { start: 165, duration: 120, Component: ControlScene },
  { start: 285, duration: 75, Component: AgentScene },
  { start: 360, duration: 90, Component: HostingScene },
  { start: 450, duration: 90, Component: EndScene },
];
