import { Composition } from "remotion";
import { LaunchVideo } from "./video";

export const RemotionRoot = () => (
  <>
    <Composition
      id="PodsteadLaunch"
      component={LaunchVideo}
      durationInFrames={540}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{ audio: true }}
    />
    <Composition
      id="PodsteadLaunchVertical"
      component={LaunchVideo}
      durationInFrames={540}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{ audio: true }}
    />
  </>
);
