/**
 * Mug: a mug of coffee on a saucer, for BOO's Keep Awake. The pointer's height
 * over the figure sets how full the mug is, on a spring; fuller is more hours
 * awake. The coffee's surface is the bright edge. At rest the mug is a little
 * over half full. The slider is the most hours a full mug holds.
 *
 * The pattern: a continuous value. One spring, a hit test against fixed screen
 * bands (the pointer's height between the rest rim and the saucer, which never
 * move), and a near wall painted over the coffee so it only shows inside.
 */
const {
  Cam, clamp, facing, fit, hull, open, poly, prism, proj, ringAt, rrect, run, spring, stepS,
  mk, pointer, put, register, disposer, solid, reflect,
} = HL;

const R = 38, H = 40, WALL = 3, SR = 58, ST = 3, REST = 0.62, LO = 5, HI = H - 4, STEAM = 62;
const HX = 0.7071, HY = -0.7071; // the handle stands on the mug's right, square to the viewer

/** A screen run ordered left to right. */
const LR = (pts) => (pts[0][0] <= pts[pts.length - 1][0] ? pts : pts.slice().reverse());

function mount({ stage, svg, read, onPick, restShare }, value) {
  const bag = disposer();
  let most = value;

  const C = Cam(45, 0.5, 1.78);
  fit(C, [[-SR, -SR, -ST], [SR, SR, -ST], [SR, -SR, -ST], [-SR, SR, -ST], [-R, -R, H], [R + 22, -R - 22, H], [0, 0, H + 8 + STEAM]], 200, 166);
  const P = proj(C), front = facing(C);

  const saucer = rrect(-SR, -SR, SR, SR, SR, 14), saucerIn = rrect(-SR + 2, -SR + 2, SR - 2, SR - 2, SR - 2, 14);
  const well = rrect(-R - 6, -R - 6, R + 6, R + 6, R + 6, 14);
  const outer = rrect(-R, -R, R, R, R, 14), inner = rrect(-R + WALL, -R + WALL, R - WALL, R - WALL, R - WALL, 14);
  const g = mk("g", {}, svg);
  reflect(svg, g, P, front, saucer, -ST, 12);

  // saucer: a thin round plate, and the shallow well the mug sits in
  put(solid(g), prism(P, front, saucer, saucerIn, -ST, 0));
  mk("path", { d: poly(ringAt(P, well, 0)), class: "nf lo" }, g);

  // handle: a flat loop standing out from the right, its thickness a second, dim line behind it
  const loop = (s0, z0, s1, z1, r, off) => rrect(s0, z0, s1, z1, r, 6).map((q) => P(q.u * HX + off, q.u * HY + off, q.v));
  mk("path", { d: poly(loop(R - 4, 9, R + 18, 33, 10, 2.2)), class: "lo" }, g);
  mk("path", { d: poly(loop(R - 4, 9, R + 18, 33, 10, 0)), class: "sil" }, g);
  mk("path", { d: poly(loop(R + 3, 15, R + 11, 27, 4, 0)), class: "nf" }, g);

  // body: the outer wall, the far inside of the rim
  mk("path", { d: poly(hull(ringAt(P, outer, 0).concat(ringAt(P, outer, H)))), class: "sil" }, g);
  mk("path", { d: poly(ringAt(P, inner, H)), class: "nf" }, g);
  // inside: the far wall down to the coffee, then the coffee's surface (bright), redrawn as the level moves
  const farWall = mk("path", { class: "nf lo" }, g);
  const coffee = mk("path", { class: "hi" }, g);
  // the near wall, opaque, from the rim's inner edge down the outside, painted over the coffee
  const iF = LR(ringAt(P, run(inner, front), H)), oT = LR(ringAt(P, run(outer, front), H)), oB = LR(ringAt(P, run(outer, front), 0));
  mk("path", { d: poly([...iF, oT[oT.length - 1], ...oB.slice().reverse(), oT[0]]), class: "fo" }, g);
  mk("path", { d: open(oT), class: "nf lo" }, g);
  mk("path", { d: open(iF), class: "nf" }, g);
  mk("path", { d: open([oT[0], ...oB, oT[oT.length - 1]]), class: "nf sil" }, g);
  // a band glazed round the mug a third of the way up, the one mark a real mug would carry
  mk("path", { d: open(ringAt(P, run(outer, front), H * 0.34)), class: "nf lo" }, g);

  // steam: three wisps over the cup, painted last; they stand taller the fuller it is
  const WISPS = [[-12, 6, 1], [2, -4, -1], [14, -14, 1]];
  const wisps = WISPS.map(() => mk("path", { class: "nf lo" }, g));
  const steam = (z, f) => WISPS.map(([x, y, dir], i) => {
    const len = 2 + STEAM * f * f * (i === 1 ? 1 : 0.7), pts = [];
    for (let t = 0; t <= 1.0001; t += 1 / 12) pts.push(P(x + dir * 3.2 * Math.sin(t * Math.PI * 1.6), y - dir * 3.2 * Math.sin(t * Math.PI * 1.6), Math.max(z, H) + 6 + t * len));
    return len < 8 ? "" : open(pts); // a nearly empty cup has gone cold
  });

  // A host may say where the coffee rests (BOO: the hours chosen, as a share of a full mug).
  const rest = () => clamp(restShare ? restShare() : REST, 0.04, 1);
  const level = spring(LO + (HI - LO) * rest(), { eps: 0.05 });
  let drawn = NaN;
  function draw() {
    const z = level.x;
    if (z === drawn) return;
    drawn = z;
    coffee.setAttribute("d", poly(ringAt(P, inner, z)));
    farWall.setAttribute("d", open(ringAt(P, run(inner, (q) => !front(q)), z)));
    steam(z, (z - LO) / (HI - LO)).forEach((d, i) => wisps[i].setAttribute("d", d));
  }

  const B = register(stage, (dt) => { const m = stepS(level, dt); draw(); return m; });
  bag.add(B.unregister);

  // The bands never move: the pointer's screen height between the full rim and the empty floor, at rest.
  const yTop = P(0, 0, HI)[1], yBot = P(0, 0, LO)[1];
  const xL = P(-SR, SR, 0)[0], xR = P(R + 24, -R - 24, 0)[0];
  const share = ([x, y]) => (x < xL - 8 || x > xR + 8 ? null : clamp((yBot - y) / (yBot - yTop), 0, 1));
  const label = (f) => {
    const q = Math.max(1, Math.round(f * most * 4)); // quarter hours, at least one
    return q < 4 ? `${q * 15} m` : `${q / 4} h`;
  };
  let cur = null;
  function aim(f) {
    cur = f;
    level.t = LO + (HI - LO) * (f ?? rest());
    read.textContent = f === null ? "rest" : label(f);
    B.wake();
  }

  bag.add(pointer(stage, {
    move: (p) => aim(share(p)),
    down: (p) => { const f = share(p); if (f !== null && onPick) onPick(Math.max(0.25, Math.round(f * most * 4) / 4)); },
    leave: () => aim(null),
  }));
  bag.add(() => svg.replaceChildren());
  draw();

  return {
    set: (v) => { most = v; if (cur !== null) read.textContent = label(cur); else aim(null); },
    destroy: bag.dispose,
  };
}

hairline({
  name: "mug",
  means: "A mug of coffee on a saucer: the pointer's height fills it, and fuller keeps the PC awake longer.",
  rules: [1, 3, 5, 8],
  range: [4, 8, 12],
  tour: [[200, 190], [200, 96], [200, 140], null],
  mount,
});
