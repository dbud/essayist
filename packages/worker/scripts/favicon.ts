// Generates the favicon assets from the outline of the Es logo (@essayist/quill/ductus/es):
//
// parfit-ignore
//   public/favicon.svg           Vector, used by Chromium and Firefox.
//   public/favicon.ico           16/32/48 px, PNG-compressed entries.
//   public/apple-touch-icon.png  180 px for iOS home screens.
//
// parfit-ignore
// With --check, it exits with an error if the files in public/ differ from what it would write.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import es from "@essayist/quill/ductus/es";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { sumOf } from "@std/collections";
import { formatHex } from "culori";

const ICON_SCALE = 0.9;
const COLORS = {
  background: "oklch(15% 0.01 60)", // --color-ink, light
  letters: "oklch(99% 0 0)", // --color-surface, light
};
const ICO_SIZES = [16, 32, 48];
const TOUCH_ICON_SIZE = 180;

function toHex(color: string): string {
  const hex = formatHex(color);
  if (hex === undefined) throw new Error(`Unsupported color: ${color}`);
  return hex;
}

// The letters fill ICON_SCALE of the longer side of a square, centred.
function markSvg(): string {
  const [left, top, width, height] = es.viewBox.split(" ").map(Number);
  const round = (n: number) => Math.round(n * 10) / 10;
  const side = round(Math.max(width, height) / ICON_SCALE);
  const x = round(left - (side - width) / 2);
  const y = round(top - (side - height) / 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${side} ${side}">
  <rect x="${x}" y="${y}" width="${side}" height="${side}" fill="${toHex(COLORS.background)}"/>
  <path d="${es.ink}" fill="${toHex(COLORS.letters)}"/>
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
  // Node's fetch does not take file URLs; read the wasm bytes directly. index_bg.wasm has no
  // exports-map entry, so it resolves next to the entry file.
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
  const svg = markSvg();
  const icoImages = [];
  for (const size of ICO_SIZES) {
    icoImages.push({ size, data: await rasterize(svg, size) });
  }
  const files = {
    "favicon.svg": new TextEncoder().encode(svg),
    "favicon.ico": buildIco(icoImages),
    "apple-touch-icon.png": await rasterize(svg, TOUCH_ICON_SIZE),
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
