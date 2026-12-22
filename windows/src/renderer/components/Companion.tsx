import { useId } from 'react';
import type { CompanionLookID, CompanionMood, HolidayOutfit } from '../../shared/types';
import { look as lookFor, mix } from '../../core/companion';
import { pixelCompanion } from '../../core/pixel';
import { PixelFace } from './PixelFace';
import './companion.css';

interface FaceProps {
  lookID: CompanionLookID | string; size: number; outfit?: HolidayOutfit; mood?: CompanionMood; blinks?: boolean; title?: string;
  /** Where the eyes look, each axis −1…1 (the header follows the pointer). */
  gaze?: { x: number; y: number };
  /** Pixel companions play their hover move. */
  excited?: boolean;
}

/** Any companion: an original BOO, or a pixel one. */
export function CompanionFace(p: FaceProps) {
  const px = pixelCompanion(p.lookID);
  if (!px) return <BooFace {...p} />;
  const restful = p.mood === 'resting' || p.mood === 'timedBreak';
  return <PixelFace companion={px} size={p.size} outfit={p.outfit ?? 'none'} animates={p.blinks ?? true} excited={p.excited ?? false} title={p.title}
    style={restful ? { filter: 'saturate(0.65)' } : undefined} />;
}

/**
 * Port of CompanionFace + CostumeView (CompanionView.swift), drawn in SVG on a 100×100 grid whose centre
 * matches the SwiftUI ZStack centre, so every offset carries over directly. Costumes sit above the body,
 * so the SVG overflows its box on purpose.
 */
function BooFace({ lookID, size, outfit = 'none', mood, blinks = true, title, gaze }: FaceProps) {
  const l = lookFor(lookID);
  const gid = useId().replace(/:/g, '');
  const restful = mood === 'resting' || mood === 'timedBreak';
  const mouthColor = mood === 'hungry' ? '#ebb86b' : 'rgba(0,0,0,0.55)';
  const ink = l.halloween ? l.faceInk : 'rgba(0,0,0,0.75)';
  const eyeClass = blinks ? 'boo-eye blink' : 'boo-eye';
  // Eyes shift up to 5 units toward the gaze; resting eyes droop shut a little.
  const look = `translate(${(gaze?.x ?? 0) * 5} ${(gaze?.y ?? 0) * 4})`;
  const sleepy = restful ? 'scale(1 0.55)' : '';
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className="companion" role="img" aria-label={title ?? 'Companion'}
      style={{ overflow: 'visible', filter: `${restful ? 'saturate(0.65) ' : ''}drop-shadow(0 ${size * 0.04}px ${size * 0.06}px ${l.color}73)` }}>
      {title && <title>{title}</title>}
      <defs>
        <linearGradient id={`b${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={mix(l.color, '#ffffff', 0.28)} />
          <stop offset="0.5" stopColor={l.color} />
          <stop offset="1" stopColor={mix(l.color, '#000000', 0.14)} />
        </linearGradient>
      </defs>
      {l.halloween && outfit === 'none' && <rect x="47" y="-11" width="10" height="14" rx="4" fill="#5c401f" />}
      <rect x="1" y="1" width="98" height="98" rx="20" fill={`url(#b${gid})`} stroke="rgba(255,255,255,0.35)" strokeWidth="2" />
      {l.halloween ? (
        <>
          <rect x="32.5" y="15" width="2.5" height="70" rx="1.25" fill="rgba(0,0,0,0.1)" />
          <rect x="65" y="15" width="2.5" height="70" rx="1.25" fill="rgba(0,0,0,0.1)" />
          <g style={{ filter: `drop-shadow(0 0 1.5px ${l.faceInk}80)` }}>
            <polygon className={eyeClass} points="31.5,33.5 40,49.5 23,49.5" fill={ink} />
            <polygon className={eyeClass} points="68.5,33.5 77,49.5 60,49.5" fill={ink} />
            <polyline points="30,56.5 36.7,66.5 43.3,56.5 50,66.5 56.7,56.5 63.3,66.5 70,56.5" fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </>
      ) : (
        <>
          <g transform={look} className="boo-eyes">
            <g transform={sleepy} style={{ transformOrigin: '50px 49px' }}>
              <rect className={eyeClass} x="27" y="35" width="12" height="14" rx="6" fill={ink} />
              <rect className={eyeClass} x="61" y="35" width="12" height="14" rx="6" fill={ink} />
            </g>
          </g>
          <rect x="36" y="57" width="28" height="8" rx="4" fill={mouthColor} />
        </>
      )}
      <Costume outfit={outfit} />
    </svg>
  );
}

function Costume({ outfit }: { outfit: HolidayOutfit }) {
  switch (outfit) {
    case 'halloween':
      return (
        <g>
          <polygon points="50,-37 73,5 27,5" fill="#401f61" />
          <rect x="10" y="-1" width="80" height="10" rx="5" fill="#331a4d" />
          <rect x="33" y="-3" width="34" height="6" fill="#ffa500" />
        </g>
      );
    case 'winter':
      return (
        <g>
          <rect x="13" y="-7" width="74" height="30" rx="15" fill="#cc3340" />
          <rect x="10" y="15" width="80" height="10" rx="5" fill="rgba(255,255,255,0.9)" />
          <circle cx="50" cy="-10" r="8" fill="#fff" />
        </g>
      );
    case 'newYear':
      return (
        <g transform="rotate(10 50 50)">
          <polygon points="50,-39 67,11 33,11" fill="#f2c740" />
          <circle cx="58" cy="-42" r="5" fill="#ff69b4" />
        </g>
      );
    case 'eid':
      return (
        <g fill="#fad959">
          <path d="M56 -30 A18 18 0 1 0 56 6 A22 22 0 0 1 56 -30 Z" />
          <polygon points="66,-24 68,-19 73,-19 69,-16 71,-11 66,-14 61,-11 63,-16 59,-19 64,-19" />
        </g>
      );
    case 'crown':
      return <polygon points="24,7 24,-23 39.6,-8 50,-23 60.4,-8 76,-23 76,7" fill="#f7cc33" />;
    case 'shades':
      return (
        <g fill="#000">
          <rect x="18" y="38" width="30" height="20" rx="5" />
          <rect x="52" y="38" width="30" height="20" rx="5" />
          <rect x="47" y="44" width="6" height="3" />
        </g>
      );
    case 'bow':
      return (
        <g fill="#f2597f">
          <polygon points="60,-10 80,0 60,10" />
          <polygon points="100,-10 80,0 100,10" />
          <circle cx="80" cy="0" r="3.5" />
        </g>
      );
    default:
      return null;
  }
}
