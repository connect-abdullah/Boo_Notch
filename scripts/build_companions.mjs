// Turns the @pixelitup/react npm package (MIT) into the app's companion art:
//   BOO/Resources/Companions.png   every distinct 16×16 frame, 64 per row
//   BOO/Resources/Companions.json  names, search tags, animations and where a hat or glasses go
//
//   npm pack @pixelitup/react && tar xzf pixelitup-react-*.tgz
//   node scripts/build_companions.mjs package
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';

const pkg = process.argv[2];
if (!pkg) { console.error('usage: node scripts/build_companions.mjs <unpacked @pixelitup/react>'); process.exit(1); }
const out = path.join(import.meta.dirname, '../BOO/Resources');
const COLS = 64;

// The sets shipkaro.dev/pixels/icons uses; everything else is its "UI" set.
const groups = {
  Characters: 'alien artist astronaut barista caped-hero chef construction-worker detective developer doctor engineer farmer firefighter gardener ghost knight mail-carrier masked-hero mechanic ninja nurse pilot pirate police-officer princess robot scientist speedster student teacher vampire viking wizard zombie',
  Animals: 'bear bee bird butterfly cat dinosaur dog dragon duck fish fox frog owl panda penguin rabbit snail turtle unicorn whale',
  Food: 'apple avocado banana burger donut fries ice-cream pizza popcorn strawberry taco tea watermelon',
  Emoji: 'angry cool cry happy heart-eyes laugh party sad sleepy surprised thinking wink',
  Vehicles: 'ambulance bike bus car fire-truck helicopter hot-air-balloon motorcycle plane police-car rocket sailboat scooter ship skateboard submarine taxi tractor train tram truck ufo van',
  'Life & Fun': 'balloon candle christmas-tree confetti fireworks lantern party-popper pumpkin ring snowman bathtub door key-ring lamp mailbox plant shirt sofa suitcase tent bandage brain dna first-aid heart-pulse pill stethoscope syringe tooth virus atom binoculars chalkboard flask graduation-cap magnet microscope planet ruler test-tube baseball basketball bow chess-knight dumbbell joystick kite playing-cards soccer-ball sword',
  Things: '',
};
const groupNames = Object.keys(groups);
const groupOf = Object.fromEntries(groupNames.flatMap(g => groups[g].split(' ').filter(Boolean).map(n => [n, g])));

// Outfits in the same pixel style. Hats have no bottom outline: their last two rows cover the top of the head; shades sit on the eye row.
const ink = '#2A1633';
const outfits = {
  halloween: { colors: { k: ink, p: '#6B3FA0', P: '#8E5CC9', o: '#FF9F1C' }, rows: [
    '........kk......', '......kkpk......', '.....kPpk.......', '.....kPppk......', '....kPppppk.....',
    '....koooook.....', '..kkkkkkkkkkkk..', '.kPppppppppppk..'] },
  winter: { colors: { k: '#5A0F1E', r: '#E0364F', s: '#B3203A', w: '#FFFFFF', g: '#D5DCE8' }, rows: [
    '.......ww.......', '......wwwg......', '......kwgk......', '....kkrrrskk....', '...krrsrrsrsk...',
    '...krrsrrsrsk...', '..wwwwwwwwwwwg..', '..gwgwgwgwgwgg..'] },
  newYear: { colors: { k: '#5A2A00', y: '#FFD447', c: '#FF5C8A', b: '#4DA3FF' }, rows: [
    '......y..y......', '.......cc.......', '......ykky......', '......kyyk......', '.....kcycyk.....',
    '.....kyyyyk.....', '....kybyybyk....', '....kyyyyyyk....'] },
  eid: { colors: { y: '#FFD447', s: '#E0A100' }, rows: [
    '.....yyy........', '....yys....y....', '...yys....yyy...', '...yys.....y....', '...yyss.........',
    '....yyyssy......', '.....yyyy.......', '................', '................'] },
  crown: { colors: { k: '#5A3A00', y: '#FFD447', s: '#E0A100', r: '#FF3B5C', b: '#4DA3FF' }, rows: [
    '...k...kk...k...', '..kyk.kyyk.kyk..', '..kyykyyyykyyk..', '..kyyyyyyyyysk..', '..kybyyrryybsk..', '..kssssssssssk..'] },
  shades: { colors: { k: '#15131C', w: '#8FA3C8' }, rows: [
    '..kkkkkkkkkkkk..', '..kwkkk..kwkkk..', '..kkkkk..kkkkk..', '...kkk....kkk...'] },
  bow: { colors: { k: '#7A1038', p: '#FF6FA0', d: '#E0407A' }, rows: [
    '........kk...kk.', '.......kppk.kppk', '.......kpppkpppk', '.......kpdkdkdpk', '.......kppk.kppk', '........kk...kk.'] },
};

const source = fs.readFileSync(path.join(pkg, 'dist/index.js'), 'utf8');
const icons = [...source.matchAll(/createPixelIcon\((\{ "name".*\})\);/g)].map(m => JSON.parse(m[1]));
assert.equal(icons.length, fs.readdirSync(path.join(pkg, 'dist/generated/icons')).length, 'an icon was not parsed');

const rgb = hex => { assert.match(hex, /^#[0-9A-F]{6}$/i); return parseInt(hex.slice(1), 16); };

/** Paints layers of "Mx yhNvNh-Nz" rectangles into a 256-pixel tile; -1 is transparent. */
function paint(layers, dx = 0, dy = 0) {
  const px = new Array(256).fill(-1);
  for (const [, fill, d, opacity] of layers) {
    assert.equal(opacity, undefined);
    const rects = [...d.matchAll(/M(\d+) (\d+)h(\d+)v(\d+)h-\d+z/g)];
    assert.equal(rects.map(r => r[0]).join(''), d, 'unexpected path: ' + d);
    for (const [, x, y, w, h] of rects.map(r => r.map(Number)))
      for (let j = y + dy; j < y + dy + h; j++) for (let i = x + dx; i < x + dx + w; i++)
        if (i >= 0 && i < 16 && j >= 0 && j < 16) px[j * 16 + i] = rgb(fill);
  }
  return px;
}

const tiles = [], seen = new Map();
function tile(px) {
  const key = px.join();
  if (!seen.has(key)) { seen.set(key, tiles.length); tiles.push(px); }
  return seen.get(key);
}

const layersOf = (c, frame) => [
  ...(c.s ?? [...(c.sh ?? []), ...(c.f?.[frame] ?? [])]),
  ...(c.fs ?? [...(c.fsh ?? []), ...(c.ff?.[frame] ?? [])]), // eyes and blush
];

/** Reads one CSS state back into [[tile, milliseconds], …]. */
function animation(icon, state) {
  if (!icon.states?.includes(state)) return undefined;
  const css = icon.css, keyframes = part => {
    const m = css.match(new RegExp(`@keyframes pxu-${icon.name}-${state}-${part}\\{((?:[\\d.]+%\\{[^}]*\\})+)\\}`));
    return m && [...m[1].matchAll(/([\d.]+)%\{([^}]*)\}/g)].map(k => [Number(k[1]), k[2]]);
  };
  const total = Number(css.match(new RegExp(`animation:pxu-${icon.name}-${state}-[\\w-]+ (\\d+)ms step-end`))[1]);
  const frames = icon.frames.map(keyframes), move = keyframes('m');
  const at = (keys, t) => keys?.filter(k => k[0] <= t).at(-1)?.[1];
  const cuts = [...new Set([...frames, move].flatMap(k => k ?? []).map(k => k[0]))].filter(t => t < 100).sort((a, b) => a - b);
  assert.equal(cuts[0], 0);
  const steps = [];
  cuts.forEach((t, i) => {
    const shown = frames.findIndex(k => at(k, t) === 'opacity:1');
    assert.notEqual(shown, -1, `${icon.name} ${state} shows nothing at ${t}%`);
    const shift = at(move, t)?.match(/translate\((-?\d+)px,\s*(-?\d+)px\)/)?.slice(1).map(Number) ?? [0, 0];
    const id = tile(paint(layersOf(icon.color, shown), ...shift));
    const ms = Math.round(((cuts[i + 1] ?? 100) - t) / 100 * total);
    if (steps.at(-1)?.[0] === id) steps.at(-1)[1] += ms; else steps.push([id, ms]);
  });
  return steps.length > 1 ? steps : undefined;
}

/** Head centre, top row and eye row. Eyes are the marked ones, else whatever changes in the blink frame. */
function anchors(icon, base) {
  const blink = icon.frames?.indexOf('blink') ?? -1;
  let eyes = paint(layersOf(icon.color, 0).filter(l => l[0] === 'e'));
  if (eyes.every(p => p < 0) && blink > 0) {
    const shut = paint(layersOf(icon.color, blink));
    eyes = base.map((p, i) => (p !== shut[i] ? p : -1));
  }
  const at = list => list.flatMap((p, i) => (p >= 0 ? [[i % 16, i >> 4]] : []));
  const mean = (pts, k) => pts.reduce((s, p) => s + p[k], 0) / pts.length + 0.5;
  const e = at(eyes), body = at(base);
  const x = Math.round(Math.min(11, Math.max(5, mean(e.length ? e : body, 0))));
  // Climb from the face while the head is solid, so a hat sits on the head and not on an antenna or a whale's spout.
  const solid = row => [-2, -1, 0, 1].filter(d => base[row * 16 + x + d] >= 0).length >= 3;
  let top = Math.floor(mean(e.length ? e : body, 1));
  if (solid(top)) while (top > 0 && solid(top - 1)) top--;
  else top = Math.min(...body.map(p => p[1])); // hollow in the middle
  return { x, top, eye: e.length ? Math.floor(mean(e, 1)) : Math.min(13, top + 5) };
}

const companions = icons.map(icon => {
  const doc = fs.readFileSync(path.join(pkg, `dist/generated/icons/${icon.name}.d.ts`), 'utf8').match(/^\/\*\* (.+?)(?: \(animated: .*?\))?\. Tags: (.*)\. \*\/$/m);
  assert.ok(doc, icon.name);
  const base = paint(layersOf(icon.color, 0));
  const body = icon.color.s ?? [...(icon.color.sh ?? []), ...(icon.color.f?.[0] ?? [])];
  return {
    id: icon.name, title: doc[1], group: groupOf[icon.name] ?? 'Things', tags: doc[2],
    color: rgb((body.find(l => l[0] === 'b') ?? body[0])[1]),
    tile: tile(base), idle: animation(icon, 'idle'), hover: animation(icon, 'hover'), ...anchors(icon, base),
  };
}).sort((a, b) => groupNames.indexOf(a.group) - groupNames.indexOf(b.group) || a.title.localeCompare(b.title));
for (const name of Object.keys(groupOf)) assert.ok(companions.some(c => c.id === name), 'no icon called ' + name);

const worn = Object.fromEntries(Object.entries(outfits).map(([name, { colors, rows }]) => {
  const px = new Array(256).fill(-1);
  rows.forEach((row, y) => {
    assert.equal(row.length, 16, name + ': ' + row);
    [...row].forEach((c, x) => { if (c !== '.') px[y * 16 + x] = rgb(colors[c]); });
  });
  return [name, { tile: tile(px), rows: rows.length }];
}));

// PNG: RGBA, no filter.
const h = Math.ceil(tiles.length / COLS) * 16, w = COLS * 16, raw = Buffer.alloc(h * (w * 4 + 1));
tiles.forEach((px, t) => px.forEach((p, i) => {
  if (p < 0) return;
  const x = (t % COLS) * 16 + (i % 16), y = Math.floor(t / COLS) * 16 + (i >> 4);
  raw.writeUInt32BE(p * 256 + 255, y * (w * 4 + 1) + 1 + x * 4);
}));
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length); crc.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([len, body, crc]);
};
const head = Buffer.alloc(13);
head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 6, 0, 0, 0], 8);
fs.writeFileSync(path.join(out, 'Companions.png'), Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('sRGB', Buffer.from([0])),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
fs.writeFileSync(path.join(out, 'Companions.json'),
  `{"outfits":${JSON.stringify(worn)},\n"companions":[\n${companions.map(c => JSON.stringify(c)).join(',\n')}\n]}\n`);
fs.copyFileSync(path.join(pkg, 'LICENSE'), path.join(out, 'PixelItUp-LICENSE.txt'));
console.log(`${companions.length} companions, ${tiles.length} frames`);
