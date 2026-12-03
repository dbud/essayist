// Generates the favicons from the outline of the Es logo:
//
// parfit-ignore
//   public/favicon.svg           Chrome and Firefox. No background, light letters in dark mode.
//   public/favicon.ico           16, 32 and 48 px on a paper squircle.
//   public/apple-touch-icon.png  180 px for Safari and iOS, on a paper squircle.
//
// parfit-ignore
// With --check, exits with an error if the files in public/ are out of date.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import es from "@essayist/quill/ductus/es";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { sumOf } from "@std/collections";
import { formatHex } from "culori";

// How much of the icon the letters fill.
const BARE_SCALE = 0.94;
const PAPER_SCALE = 0.78;
const SQUIRCLE_EXPONENT = 5;
// Outline width in font units.
const WEIGHT = 90;
const COLORS = {
  paper: "oklch(100% 0 50)", // --color-paper, light
  ink: "oklch(15% 0.01 60)", // --color-ink, light
  darkInk: "oklch(95% 0.01 60)", // --color-ink, dark
};
const ICO_SIZES = [16, 32, 48];
const TOUCH_ICON_SIZE = 180;

function toHex(color: string): string {
  const hex = formatHex(color);
  if (hex === undefined) throw new Error(`Unsupported color: ${color}`);
  return hex;
}

const round = (n: number) => Math.round(n * 10) / 10;

// Polygon points of a squircle filling the square at `x`, `y`.
function squircle(x: number, y: number, side: number): string {
  const half = side / 2;
  const count = 128;
  const along = (t: number) => Math.sign(t) * Math.abs(t) ** (2 / SQUIRCLE_EXPONENT) * half;
  const points = Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * 2 * Math.PI;
    return `${round(x + half + along(Math.cos(angle)))},${round(y + half + along(Math.sin(angle)))}`;
  });
  return points.join(" ");
}

function markSvg(paper: boolean): string {
  const [left, top, width, height] = es.viewBox.split(" ").map(Number);
  const side = round(Math.max(width, height) / (paper ? PAPER_SCALE : BARE_SCALE));
  const x = round(left - (side - width) / 2);
  const y = round(top - (side - height) / 2);
  const ink = toHex(COLORS.ink);
  const dark = toHex(COLORS.darkInk);
  const background = paper
    ? `<polygon points="${squircle(x, y, side)}" fill="${toHex(COLORS.paper)}"/>`
    : `<style>@media (prefers-color-scheme: dark) { path { fill: ${dark}; stroke: ${dark} } }</style>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${side} ${side}">
  ${background}
  <path d="${es.ink}" fill="${ink}" stroke="${ink}" stroke-width="${WEIGHT}" stroke-linejoin="round"/>
</svg>
`;
}

function buildIco(images: { size: number; data: Uint8Array }[]): Uint8Array {
  const count = images.length;
  const headerSize = 6 + count * 16;
  const dataSize = sumOf(images, (image) => image.data.length);
  const buffer = new Uint8Array(headerSize + dataSize);
  const view = new DataView(buffer.buffer);
  view.setUint16(2, 1, true); // Resource type: icon.
  view.setUint16(4, count, true);
  let offset = headerSize;
  for (const [index, image] of images.entries()) {
    const entry = 6 + index * 16;
    view.setUint8(entry, image.size);
    view.setUint8(entry + 1, image.size);
    view.setUint16(entry + 4, 1, true); // Color planes.
    view.setUint16(entry + 6, 32, true); // Bits per pixel.
    view.setUint32(entry + 8, image.data.length, true);
    view.setUint32(entry + 12, offset, true);
    buffer.set(image.data, offset);
    offset += image.data.length;
  }
  return buffer;
}

let wasmReady: Promise<void> | undefined;

async function rasterize(svg: string, size: number): Promise<Uint8Array> {
  // initWasm needs the bytes of index_bg.wasm. The package doesn't export that file, so its path
  // comes from the package entry, which is in the same folder. Node's fetch can't read file URLs,
  // so the bytes are read from disk.
  wasmReady ??= initWasm(
    readFileSync(fileURLToPath(new URL("index_bg.wasm", import.meta.resolve("@resvg/resvg-wasm")))),
  );
  await wasmReady;
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: size },
    font: { loadSystemFonts: false },
  });
  const image = resvg.render();
  const png = new Uint8Array(image.asPng());
  image.free();
  resvg.free();
  return png;
}

async function buildOutputs(): Promise<{ file: string; path: URL; data: Uint8Array }[]> {
  const onPaper = markSvg(true);
  const icoImages = [];
  for (const size of ICO_SIZES) {
    icoImages.push({ size, data: await rasterize(onPaper, size) });
  }
  const files = {
    "favicon.svg": new TextEncoder().encode(markSvg(false)),
    "favicon.ico": buildIco(icoImages),
    "apple-touch-icon.png": await rasterize(onPaper, TOUCH_ICON_SIZE),
  };
  return Object.entries(files).map(([file, data]) => ({
    file,
    path: new URL(`../public/${file}`, import.meta.url),
    data,
  }));
}

function sameBytes(path: URL, data: Uint8Array): boolean {
  return existsSync(path) && readFileSync(path).equals(data);
}

const outputs = await buildOutputs();
if (process.argv.includes("--check")) {
  const stale = outputs.filter(({ path, data }) => !sameBytes(path, data));
  if (stale.length > 0) {
    console.error(`favicon stale: ${stale.map(({ file }) => file).join(", ")}`);
    console.error("run: pnpm -C packages/worker run favicon");
    process.exit(1);
  }
  console.log("favicon assets up to date");
} else {
  for (const { file, path, data } of outputs) {
    writeFileSync(path, data);
    console.log(`wrote public/${file} (${data.length} bytes)`);
  }
}
