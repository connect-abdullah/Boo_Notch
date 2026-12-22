import { useEffect, useState, type CSSProperties } from 'react';
import type { HolidayOutfit } from '../../shared/types';
import { ambientSteps, ATLAS_COLUMNS, wornOutfit, type PixelCompanion, type Steps } from '../../core/pixel';

/** The tile on show now. Sets one timer per step of the drawing, so a still companion costs nothing. */
function useTile(steps: Steps, still: number): number {
  const [tile, setTile] = useState(still);
  useEffect(() => {
    if (!steps.length) { setTile(still); return; }
    let i = 0;
    let timer = 0;
    const show = () => {
      setTile(steps[i][0]);
      timer = window.setTimeout(show, steps[i][1]);
      i = (i + 1) % steps.length;
    };
    show();
    return () => window.clearTimeout(timer);
  }, [steps, still]);
  return tile;
}

const NONE: Steps = [];
const ambient = new Map<string, Steps>();
const ambientOf = (c: PixelCompanion) => {
  if (!ambient.has(c.id)) ambient.set(c.id, ambientSteps(c));
  return ambient.get(c.id)!;
};

/** A 16×16 Pixel It Up companion from the shared sprite sheet (port of PixelFace in PixelCompanion.swift). */
export function PixelFace({ companion, size, outfit, animates, excited, title, className, style }: {
  companion: PixelCompanion; size: number; outfit: HolidayOutfit; animates: boolean; excited: boolean; title?: string; className?: string; style?: CSSProperties;
}) {
  const reduce = document.documentElement.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const steps = reduce ? NONE : excited && companion.hover ? companion.hover : animates ? ambientOf(companion) : NONE;
  const tile = useTile(steps, companion.tile);
  // Whole screen pixels per sprite pixel, or the art looks uneven.
  const cell = Math.max(1, Math.floor((size * devicePixelRatio) / 16)) / devicePixelRatio;
  const inset = (size - 16 * cell) / 2;
  const worn = wornOutfit(companion, outfit);
  return (
    <span className={`companion pixel ${className ?? ''}`} role="img" aria-label={title ?? companion.title} title={title} style={{ width: size, height: size, ...style }}>
      <i style={sprite(tile, cell, inset, inset)} />
      {worn && <i style={sprite(worn.tile, cell, inset + worn.x * cell, inset + worn.y * cell)} />}
    </span>
  );
}

function sprite(tile: number, cell: number, left: number, top: number): CSSProperties {
  return {
    left, top, width: 16 * cell, height: 16 * cell,
    backgroundSize: `${ATLAS_COLUMNS * 16 * cell}px auto`,
    backgroundPosition: `${-(tile % ATLAS_COLUMNS) * 16 * cell}px ${-Math.floor(tile / ATLAS_COLUMNS) * 16 * cell}px`,
  };
}
