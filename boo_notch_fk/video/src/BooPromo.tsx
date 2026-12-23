import React from "react";
import { AbsoluteFill, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { Audio } from "@remotion/media";
import { Desktop } from "./Desktop";
import { MUSIC_FRAMES, MusicScene } from "./MusicClip";
import { MeetWindow, Notch } from "./NotchUI";
import { Outro } from "./Outro";
import { CUES, Camera, ClaudeScene, Cue, FRAMES, FilesScene, LimitsScene, PairScene, QuietScene, YoursScene } from "./Scenes";
import { CLICKS, T, WAYPOINTS, zoomAt } from "./timeline";
import { Caption, ClickRing, Cursor, clamp } from "./ui";

// Sound cues come from the same beats as the visuals: a click on every cursor press, a soft sweep for each notch motion.
const OPENING: Cue[] = [
  ...CLICKS.map((c): Cue => [c, "click", 0.5]),
  [T.check + 1, "pop", 0.35],
  [T.openA, "whoosh", 0.25], [T.collapseA, "whoosh", 0.2], [T.blob, "whoosh", 0.3], [T.openB, "whoosh", 0.25],
];

export const Stage: React.FC<{ zoom?: boolean; captions?: boolean }> = ({ zoom = true, captions = true }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ transformOrigin: "960px 0px", scale: String(zoom ? zoomAt(f) : 1) }}>
        <Desktop />
        <Notch />
        <MeetWindow />
        {WAYPOINTS.filter((w) => w.click !== undefined).map((w) => <ClickRing key={w.click} at={w.click!} x={w.x} y={w.y} />)}
        <Cursor />
      </AbsoluteFill>
      {captions && <>
      <Caption text="Your notch, put to work." from={24} to={124} />
      <Caption text="Tasks, focus and notes, one tap away." from={T.openA + 44} to={T.collapseA - 8} />
      <Caption text="Your timer stays in the notch." from={T.collapseA + 20} to={T.meet + 6} />
      <Caption text="Join any call in a click." from={T.blob + 16} to={T.join + 26} />
      <Caption text="See your progress." from={T.insights + 14} to={T.cup - 10} />
      <Caption text="Keep your Mac awake for as long as you need." from={T.cup + 14} to={T.collapseB - 14} />
      </>}
    </AbsoluteFill>
  );
};

type Act = { id: string; scene: React.FC; frames: number; cues: Cue[]; captions: [text: string, from: number, to: number][] };
const ACTS: Act[] = [
  { id: "claude", scene: ClaudeScene, frames: FRAMES.claude, cues: CUES.claude, captions: [["Answer Claude Code without switching windows.", 24, 176], ["Every running task, in one tab.", 206, 298]] },
  { id: "limits", scene: LimitsScene, frames: FRAMES.limits, cues: CUES.limits, captions: [["Your Claude, Codex and Cursor limits, at a glance.", 40, 142]] },
  { id: "music", scene: MusicScene, frames: MUSIC_FRAMES, cues: [[52, "click", 0.4], [96, "whoosh", 0.25], [150, "click", 0.5]], captions: [["Pause a song with a hover.", 22, 90], ["Your music, with lyrics.", 118, 260]] },
  { id: "files", scene: FilesScene, frames: FRAMES.files, cues: CUES.files, captions: [["Drop files on the notch. AirDrop them out.", 30, 214]] },
  { id: "yours", scene: YoursScene, frames: FRAMES.yours, cues: CUES.yours, captions: [["Keep what you use. Switch off the rest.", 20, 128], ["442 companions to choose from.", 150, 266]] },
  { id: "pair", scene: PairScene, frames: FRAMES.pair, cues: CUES.pair, captions: [["Pair your Mac and PC with a code.", 16, 100], ["In sync over your own Wi-Fi. No account.", 122, 252]] },
  { id: "quiet", scene: QuietScene, frames: FRAMES.quiet, cues: CUES.quiet, captions: [["Focus on your Mac. Your iPhone goes quiet too.", 24, 206]] },
];

const FADE = 10; // each act fades in over the end of the one before
const starts = ACTS.map((_, i) => T.outro + ACTS.slice(0, i).reduce((n, a) => n + a.frames - FADE, 0));
const OUTRO_AT = starts[starts.length - 1] + ACTS[ACTS.length - 1].frames - FADE;
export const PROMO_FRAMES = OUTRO_AT + 110;

const FadeIn: React.FC<{ children: React.ReactNode }> = ({ children }) => <AbsoluteFill style={{ opacity: interpolate(useCurrentFrame(), [0, FADE], [0, 1], clamp) }}>{children}</AbsoluteFill>;

const Sounds: React.FC<{ cues: Cue[]; at?: number }> = ({ cues, at = 0 }) => (
  <>{cues.map(([f, file, vol], i) => <Sequence key={i} from={at + f} durationInFrames={30} name={file}><Audio src={staticFile(`${file}.wav`)} volume={vol} /></Sequence>)}</>
);

export const BooPromo: React.FC = () => (
  <AbsoluteFill style={{ background: "#000" }}>
    <Audio src={staticFile("music.mp3")} loop volume={0.15} />
    <Sounds cues={OPENING} />
    <Sequence durationInFrames={T.outro + FADE} name="opening"><Stage /></Sequence>
    <Camera.Provider value>
      {ACTS.map(({ id, scene: Scene, frames, captions, cues }, i) => (
        <React.Fragment key={id}>
          <Sequence from={starts[i]} durationInFrames={frames} name={id}>
            <FadeIn><Scene />{captions.map(([text, from, to]) => <Caption key={text} text={text} from={from} to={to} />)}</FadeIn>
          </Sequence>
          <Sounds cues={cues} at={starts[i]} />
        </React.Fragment>
      ))}
    </Camera.Provider>
    <Sequence from={OUTRO_AT} durationInFrames={PROMO_FRAMES - OUTRO_AT} name="outro"><Outro /></Sequence>
  </AbsoluteFill>
);
