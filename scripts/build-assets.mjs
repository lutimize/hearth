// Copies the self-hosted fonts and builds an SVG sprite from Phosphor icons (MIT).
// Run after `npm install`: node scripts/build-assets.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const nm = path.join(root, 'node_modules');
const out = path.join(root, 'assets');
fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });

const fonts = [
  ['@fontsource/atkinson-hyperlegible-next/files', 'atkinson-hyperlegible-next-latin-400-normal.woff2'],
  ['@fontsource/atkinson-hyperlegible-next/files', 'atkinson-hyperlegible-next-latin-600-normal.woff2'],
  ['@fontsource/atkinson-hyperlegible-next/files', 'atkinson-hyperlegible-next-latin-700-normal.woff2'],
  ['@fontsource/atkinson-hyperlegible-mono/files', 'atkinson-hyperlegible-mono-latin-500-normal.woff2'],
];
for (const [dir, file] of fonts) fs.copyFileSync(path.join(nm, dir, file), path.join(out, 'fonts', file));
fs.copyFileSync(path.join(nm, '@fontsource/atkinson-hyperlegible-next/LICENSE'), path.join(out, 'fonts', 'OFL-atkinson-hyperlegible.txt'));

const icons = {
  regular: ['thermometer-simple', 'phone', 'snowflake', 'warning', 'calendar-dots', 'map-pin', 'printer', 'download-simple',
    'trash', 'info', 'check-circle', 'users-three', 'person-simple-walk', 'book-open-text', 'lock-simple', 'arrow-right',
    'sun', 'cloud-snow', 'cloud', 'cloud-rain', 'drop', 'hand-soap', 'syringe', 'magnifying-glass', 'x', 'pencil-simple'],
  fill: ['fire', 'warning-octagon', 'phone-call'],
};
let sprite = '<svg xmlns="http://www.w3.org/2000/svg" style="display:none">\n';
for (const [weight, names] of Object.entries(icons)) {
  for (const name of names) {
    const file = path.join(nm, '@phosphor-icons/core/assets', weight, weight === 'regular' ? `${name}.svg` : `${name}-${weight}.svg`);
    const svg = fs.readFileSync(file, 'utf8');
    const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    const id = weight === 'regular' ? name : `${name}-${weight}`;
    sprite += `<symbol id="i-${id}" viewBox="0 0 256 256">${inner}</symbol>\n`;
  }
}
sprite += '</svg>\n';
fs.writeFileSync(path.join(out, 'icons.svg'), sprite);
fs.copyFileSync(path.join(nm, '@phosphor-icons/core/LICENSE'), path.join(out, 'LICENSE-phosphor.txt'));
// favicon: Phosphor "fire" (fill) in the accent colour
const fire = fs.readFileSync(path.join(nm, '@phosphor-icons/core/assets/fill/fire-fill.svg'), 'utf8');
fs.writeFileSync(path.join(out, 'favicon.svg'), fire.replace('<svg ', '<svg fill="#1d5c4b" '));
console.log('assets ready');
