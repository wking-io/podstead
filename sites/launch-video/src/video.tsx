import { loadFont } from "@remotion/fonts";
import { AbsoluteFill, Audio, Sequence, staticFile } from "remotion";
import { scenes } from "./scenes";

void loadFont({
  family: "Space Grotesk",
  url: staticFile("site/fonts/SpaceGrotesk-Bold.ttf"),
  weight: "700",
});

export const LaunchVideo = ({ audio }: { audio: boolean }) => (
  <AbsoluteFill
    style={{ fontFamily: '"Space Grotesk", sans-serif', fontWeight: 700, background: "#FF4ECF" }}
  >
    {scenes.map(({ start, duration, Component }) => (
      <Sequence key={start} from={start} durationInFrames={duration}>
        <Component />
      </Sequence>
    ))}
    {audio ? <Audio src={staticFile("audio/podstead-launch.wav")} /> : null}
  </AbsoluteFill>
);
