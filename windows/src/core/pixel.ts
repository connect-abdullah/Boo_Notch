import data from '../../../BOO/Resources/Companions.json';
import type { HolidayOutfit } from '../shared/types';

/** Pixel companions from Pixel It Up (port of PixelCompanion.swift). The art and index are the Mac app's own files. */

/** `[tile, milliseconds]` pairs, played in a loop. */
export type Steps = number[][];

export interface PixelCompanion {
  id: string;
  title: string;
  group: string;
  tags: string;
  /** 0xRRGGBB */
  color: number;
  tile: number;
  idle?: Steps;
  hover?: Steps;
  /** Head centre column, head top row and eye row, so outfits land on the head. */
  x: number;
  top: number;
  eye: number;
}

export const ATLAS_COLUMNS = 64;
export const PIXEL_PREFIX = 'pixel:';

export const PIXELS = data.companions as PixelCompanion[];
const byID = new Map(PIXELS.map((c) => [c.id, c]));
const outfits = data.outfits as Partial<Record<HolidayOutfit, { tile: number; rows: number }>>;

/** The saved id is prefixed because both sets have a "ghost" and a "pumpkin". */
export function pixelCompanion(id: string | null | undefined): PixelCompanion | null {
  return id?.startsWith(PIXEL_PREFIX) ? byID.get(id.slice(PIXEL_PREFIX.length)) ?? null : null;
}

export const pixelColor = (c: PixelCompanion) => '#' + c.color.toString(16).padStart(6, '0');

/** What it does on its own: its blink, or its hover move with a rest in between when it has no blink. */
export function ambientSteps(c: PixelCompanion): Steps {
  return c.idle ?? (c.hover ? [...c.hover, [c.tile, 3000]] : []);
}

/** The outfit's tile and where it goes, in sprite pixels: shades over the eyes, the rest sitting on the head. */
export function wornOutfit(c: PixelCompanion, o: HolidayOutfit): { tile: number; x: number; y: number } | null {
  const worn = outfits[o];
  if (!worn) return null;
  return { tile: worn.tile, x: c.x - 8, y: o === 'shades' ? c.eye - 1 : c.top - worn.rows + (o === 'bow' ? 3 : 2) };
}
