// Generates the PLACEHOLDER icons of the installable app: plain solid colour squares, no artwork, no third party image.
// They stay like this until the identity of the app is decided (issues 84 and 86).
// Run from the repository root: node scripts/generate-pwa-icons.mjs
// Keep THEME_COLOR equal to THEME_COLOR in apps/web/src/lib/pwa.ts, a test compares them.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const THEME_COLOR = "#171717";
const outDir = new URL("../apps/web/public/icons/", import.meta.url);

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buffer) => {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};

/** A square PNG, 8 bit RGB, one colour */
export function solidPng(size, hex) {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const row = Buffer.alloc(1 + size * 3);
  for (let x = 0; x < size; x++) row.set([r, g, b], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

mkdirSync(outDir, { recursive: true });
// A solid square is already inside the safe zone of a maskable icon, so the three files differ only in name and size
for (const [name, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["icon-maskable-512.png", 512]]) {
  writeFileSync(new URL(name, outDir), solidPng(size, THEME_COLOR));
  console.log("wrote", name);
}
