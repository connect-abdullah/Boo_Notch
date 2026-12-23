import { Composition, Still } from "remotion";
import { BooPromo, PROMO_FRAMES } from "./BooPromo";
import { CLIP, CLIPS, Clip, SCENE_IDS, SceneClip, sceneInfo } from "./Clip";
import { FPS } from "./timeline";

const STILLS = [["open", 270], ["insights", 860], ["awake", 1040], ["meet", 520]] as const;

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="BooPromo" component={BooPromo} width={1920} height={1080} fps={FPS} durationInFrames={PROMO_FRAMES} />
    {CLIPS.map((c) => <Composition key={c.id} id={`Clip-${c.id}`} component={Clip} defaultProps={{ from: c.from }} width={CLIP.w} height={CLIP.h} fps={FPS} durationInFrames={c.to - c.from} />)}
    {STILLS.map(([id, from]) => <Still key={id} id={`Frame-${id}`} component={Clip} defaultProps={{ from }} width={CLIP.w} height={CLIP.h} />)}
    {SCENE_IDS.map((id) => <Composition key={id} id={`Clip-${id}`} component={SceneClip} defaultProps={{ id }} width={CLIP.w} height={CLIP.h} fps={FPS} durationInFrames={sceneInfo(id).frames} />)}
    {SCENE_IDS.map((id) => <Still key={id} id={`Frame-${id}`} component={SceneClip} defaultProps={{ id, from: sceneInfo(id).poster }} width={CLIP.w} height={CLIP.h} />)}
  </>
);
