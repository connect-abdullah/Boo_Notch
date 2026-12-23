// Bundles the main process, preload and both renderer pages into dist/ with esbuild.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const out = path.join(root, 'dist');
// The version BOO shows and compares: npm allows only three numbers in "version", a Windows-only release adds a fourth.
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).build.buildVersion;
const prod = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
fs.rmSync(out, { recursive: true, force: true });

const common = { bundle: true, sourcemap: prod ? false : 'inline', minify: prod, logLevel: 'info', absWorkingDir: root };

await build({
  ...common,
  entryPoints: { main: 'src/main/main.ts', preload: 'src/main/preload.ts' },
  outdir: out,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  // The Microsoft app registration's client ID is baked in at build time (see README, "Microsoft account").
  define: { 'process.env.BOO_MS_CLIENT_ID': JSON.stringify(process.env.BOO_MS_CLIENT_ID ?? ''), 'process.env.BOO_VERSION': JSON.stringify(version) },
});

await build({
  ...common,
  entryPoints: { notch: 'src/renderer/notch/Notch.tsx', settings: 'src/renderer/settings/Settings.tsx' },
  outdir: path.join(out, 'renderer'),
  platform: 'browser',
  target: 'chrome130',
  format: 'iife',
  jsx: 'automatic',
  // Astryx ships its theme fonts as local woff2 files; keep them next to the bundle (CSP allows only 'self').
  external: ['companions.png'],
  loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' },
  assetNames: 'fonts/[name]-[hash]',
  define: { 'process.env.NODE_ENV': JSON.stringify(prod ? 'production' : 'development') },
});

for (const page of ['notch', 'settings']) {
  fs.copyFileSync(path.join(root, 'src/renderer/html', `${page}.html`), path.join(out, 'renderer', `${page}.html`));
}
fs.cpSync(path.join(root, 'assets'), path.join(out, 'assets'), { recursive: true });
// The pixel companions are the Mac app's own art, so both apps always offer the same ones.
fs.copyFileSync(path.join(root, '../BOO/Resources/Companions.png'), path.join(out, 'renderer', 'companions.png'));
fs.copyFileSync(path.join(root, '../BOO/Resources/PixelItUp-LICENSE.txt'), path.join(out, 'renderer', 'PixelItUp-LICENSE.txt'));
// The WinRT helper (music and Focus) runs in PowerShell, so it ships as a real file next to the bundle.
fs.cpSync(path.join(root, 'src/main/helpers'), path.join(out, 'helpers'), { recursive: true });
// Hairline figures are plain scripts that run before the React bundle: the host shim, the kernel, the figure.
fs.mkdirSync(path.join(out, 'renderer', 'figures'), { recursive: true });
for (const f of ['host.js', 'hairline-kernel.js', 'mug.js']) {
  fs.copyFileSync(path.join(root, 'src/renderer/figures', f), path.join(out, 'renderer', 'figures', f));
}
console.log('BOO built to', out);
