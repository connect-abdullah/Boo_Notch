import React from "react";
import { AbsoluteFill, Sequence } from "remotion";
import { Stage } from "./BooPromo";
import { MUSIC_FRAMES, MusicScene } from "./MusicClip";
import { ClaudeScene, FRAMES, FilesScene, LimitsScene, PairScene, QuietScene, RemindersScene, YoursScene } from "./Scenes";
import { T } from "./timeline";

// A feature clip: the same stage and cursor script as the promo, cropped to the notch area, no camera zoom, no captions.
export const CLIP = { w: 1344, h: 756, x: 288 };
export const CLIPS = [
  { id: "focus", from: T.openA - 24, to: T.collapseA + 20 },
  { id: "meeting", from: T.meet - 30, to: T.meetClose + 40 },
  { id: "insights", from: T.openB - 24, to: T.cup - 6 },
  { id: "awake", from: T.cup - 24, to: T.collapseB + 20 },
];

const Crop: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ background: "#000" }}>
    <div style={{ position: "absolute", left: -CLIP.x, top: 0, width: 1920, height: 1080 }}>{children}</div>
  </AbsoluteFill>
);

export const Clip: React.FC<{ from: number }> = ({ from }) => <Crop><Sequence from={-from}><Stage zoom={false} captions={false} /></Sequence></Crop>;

/** The feature scenes, each with the frame its poster image is taken from. */
const SCENES = {
  music: { scene: MusicScene, frames: MUSIC_FRAMES, poster: 190 },
  claude: { scene: ClaudeScene, frames: FRAMES.claude, poster: 60 },
  limits: { scene: LimitsScene, frames: FRAMES.limits, poster: 120 },
  files: { scene: FilesScene, frames: FRAMES.files, poster: 140 },
  yours: { scene: YoursScene, frames: FRAMES.yours, poster: 200 },
  pair: { scene: PairScene, frames: FRAMES.pair, poster: 180 },
  quiet: { scene: QuietScene, frames: FRAMES.quiet, poster: 130 },
  reminders: { scene: RemindersScene, frames: FRAMES.reminders, poster: 90 },
};
export type SceneId = keyof typeof SCENES;
export const SCENE_IDS = Object.keys(SCENES) as SceneId[];
export const sceneInfo = (id: SceneId) => SCENES[id];
export const SceneClip: React.FC<{ id: SceneId; from?: number }> = ({ id, from = 0 }) => {
  const Scene = SCENES[id].scene;
  return <Crop><Sequence from={-from}><Scene /></Sequence></Crop>;
};
