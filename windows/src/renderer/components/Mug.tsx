import { useEffect, useRef } from 'react';

/**
 * Hosts the Hairline mug figure (figures/mug.js, made with the hairline-create skill on the
 * @lucasmarkes/hairline kernel). The page loads the kernel and the figure as plain scripts; this mounts
 * the figure into a stage the way the Hairline bench does, and passes `onPick` so a click on the cup
 * sets the Keep Awake hours. The figure's value is the hours a full mug holds.
 */
interface Figure { name: string; mount: (ctx: { stage: HTMLElement; svg: SVGSVGElement; read: { textContent: string | null }; onPick?: (h: number) => void; restShare?: () => number }, value: number) => { set: (v: number) => void; destroy: () => void } }
declare global {
  interface Window { __booFigures?: Record<string, Figure>; HL?: { inject: (root: Document) => void; mk: (tag: string, attrs: Record<string, string>, parent: Element) => SVGSVGElement } }
}

export function MugFigure({ hours, onPick, most = 12 }: { hours: number; onPick: (h: number) => void; most?: number }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const readRef = useRef<HTMLSpanElement>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const hoursRef = useRef(hours);
  hoursRef.current = hours;
  const handleRef = useRef<{ set: (v: number) => void } | null>(null);
  // The coffee rests at the hours chosen; when they change elsewhere (the slider), the mug follows.
  useEffect(() => { handleRef.current?.set(most); }, [hours, most]);

  useEffect(() => {
    const fig = window.__booFigures?.mug, HL = window.HL, stage = stageRef.current;
    if (!fig || !HL || !stage) return;
    HL.inject(document);
    stage.setAttribute('data-hairline', fig.name);
    const svg = HL.mk('svg', { viewBox: '0 0 400 320', 'aria-hidden': 'true' }, stage);
    let text: string | null = null;
    const read = {
      get textContent() { return text; },
      set textContent(v: string | null) { text = v == null ? '' : String(v); if (readRef.current) readRef.current.textContent = text === 'rest' ? '' : text; },
    };
    const handle = fig.mount({ stage, svg, read, onPick: (h) => pick.current(h), restShare: () => hoursRef.current / most }, most);
    handleRef.current = handle;
    return () => { handleRef.current = null; handle.destroy(); };
  }, [most]);

  return (
    <div className="mug-wrap" title={`${hours < 1 ? `${Math.round(hours * 60)} min` : `${hours} h`} · click the mug to choose`}>
      <div ref={stageRef} className="mug-stage" role="img" aria-label="Mug: point to fill it, click to set how long the PC stays awake" />
      <span ref={readRef} className="mug-read mono" />
    </div>
  );
}
