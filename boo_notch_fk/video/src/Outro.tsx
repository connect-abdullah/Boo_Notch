import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { FONT } from "./theme";
import { Companion, clamp } from "./ui";

export const Outro: React.FC = () => {
  const f = useCurrentFrame(); // already local to its Sequence
  const a = (s: number) => interpolate(f, [s, s + 18], [0, 1], clamp);
  return (
    <AbsoluteFill style={{ background: "#120F17", alignItems: "center", justifyContent: "center", fontFamily: FONT, opacity: interpolate(f, [0, 14], [0, 1], clamp) }}>
      <div style={{ opacity: a(4), translate: `0 ${(1 - a(4)) * 12}px` }}><Companion size={150} /></div>
      <div style={{ color: "#fff", fontSize: 150, fontWeight: 700, letterSpacing: -4, marginTop: 28, opacity: a(14) }}>BOO</div>
      <div style={{ color: "rgba(255,255,255,0.75)", fontSize: 46, fontWeight: 500, marginTop: 4, opacity: a(26) }}>Free and open source. For Mac and Windows.</div>
      <div style={{ color: "#B8ADEB", fontSize: 34, fontWeight: 500, marginTop: 26, opacity: a(38) }}>boonotch.thatshipyard.com</div>
    </AbsoluteFill>
  );
};
