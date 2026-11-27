/**
 * Generates the app icons from the "Matinee." wordmark style: an "M." monogram (Instrument Serif, the glyph is converted to a vector path so no
 * font has to be installed) in --fg on the Midnight navy, with the coral accent dot. Writes the source SVG and the PNGs, which are committed:
 *   public/icons/icon.svg, icon-192.png, icon-512.png, icon-maskable-512.png (content inside the central 80% safe zone), badge-96.png
 *   (monochrome, for the Android status bar), public/apple-touch-icon.png (180), src/app/favicon.ico (16 / 32 / 48 PNGs in an ICO).
 * Usage: pnpm icons
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import opentype from "opentype.js";
import sharp from "sharp";

const BG = "#090d20";
const FG = "#f2f4ff";
const ACCENT = "#ff4d7d";
const raw = readFileSync("scripts/assets/InstrumentSerif-Regular.ttf");
const font = opentype.parse(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));

type Glyph = { d: string; x: number; y: number; w: number; h: number; dot: { cx: number; cy: number; r: number }; width: number };

/** The "M" path and the dot, laid out like the wordmark (dot sits on the baseline after the letter) and centered in a 100 x 100 box scaled by `scale`. */
function layout(scale: number, withDot = true): Glyph {
  const size = 100 * scale * 1.05;
  const path = font.getPath("M", 0, 0, size);
  const bb = path.getBoundingBox();
  const mW = bb.x2 - bb.x1;
  const mH = bb.y2 - bb.y1;
  const r = mH * 0.115;
  const gap = mH * 0.09;
  const total = withDot ? mW + gap + 2 * r : mW;
  const left = (100 - total) / 2 - bb.x1;
  const top = (100 - mH) / 2 - bb.y1;
  const p = font.getPath("M", left, top, size);
  return { d: p.toPathData(2), x: left, y: top, w: mW, h: mH, dot: { cx: (100 - total) / 2 + mW + gap + r, cy: (100 + mH) / 2 - r, r }, width: total };
}

function svg(opts: { scale: number; bg: boolean; mono?: boolean }): string {
  const g = layout(opts.scale, true);
  const fg = opts.mono ? "#fff" : FG;
  const dot = opts.mono ? "#fff" : ACCENT;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="512" height="512">${opts.bg ? `<rect width="100" height="100" fill="${BG}"/>` : ""}<path d="${g.d}" fill="${fg}"/><circle cx="${g.dot.cx.toFixed(2)}" cy="${g.dot.cy.toFixed(2)}" r="${g.dot.r.toFixed(2)}" fill="${dot}"/></svg>`;
}

async function png(source: string, size: number): Promise<Buffer> {
  return sharp(Buffer.from(source), { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
}

/** An ICO file holding PNG images (every current browser reads them). */
function ico(images: { size: number; data: Buffer }[]): Buffer {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach((im, i) => {
    const o = 6 + 16 * i;
    head.writeUInt8(im.size >= 256 ? 0 : im.size, o);
    head.writeUInt8(im.size >= 256 ? 0 : im.size, o + 1);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(im.data.length, o + 8);
    head.writeUInt32LE(offset, o + 12);
    offset += im.data.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.data)]);
}

async function main() {
  mkdirSync("public/icons", { recursive: true });
  const any = svg({ scale: 0.74, bg: true });
  const maskable = svg({ scale: 0.5, bg: true }); // everything inside the 80% safe circle
  writeFileSync("public/icons/icon.svg", any);
  writeFileSync("public/icons/icon-192.png", await png(any, 192));
  writeFileSync("public/icons/icon-512.png", await png(any, 512));
  writeFileSync("public/icons/icon-maskable-512.png", await png(maskable, 512));
  writeFileSync("public/icons/badge-96.png", await png(svg({ scale: 0.8, bg: false, mono: true }), 96));
  writeFileSync("public/apple-touch-icon.png", await png(any, 180));
  writeFileSync("src/app/favicon.ico", ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(svg({ scale: 0.86, bg: true }), size) })))));
  console.log("icons written");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
