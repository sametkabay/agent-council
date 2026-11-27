// Builds the Turkish-only font subsets in `src/assets/fonts/`.
//
//   node scripts/subset-fonts.ts
//
// Why: the stock Fontsource `latin-ext` files cost 83 KB (Inter) and 15 KB (JetBrains Mono) gzip,
// and every Turkish page needs them for ğ Ğ ş Ş ı İ. Everything else in `latin-ext` is not used by
// the UI. The subset keeps the variable weight axis (`wght`) and only these code points:
//   U+011E U+011F  Ğ ğ        U+015E U+015F  Ş ş        U+0130 U+0131  İ ı
//   U+20BA         ₺          U+0306 U+0307 U+0327  combining breve, dot above, cedilla
// (Ç ç Ö ö Ü ü â î û, ı and the typographic quotes already live in the stock `latin` file.)
// `src/styles/fonts.css` declares the same `unicode-range`, so a character outside this set falls
// back to the system font instead of downloading another file.
//
// The committed .woff2 files are the source of truth for the build; this script only needs to run
// when the font packages are upgraded or the character set changes. It reads the stock `latin-ext`
// files from `node_modules` and overwrites the output files.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import subsetFont from "subset-font";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "src/assets/fonts");

const TURKISH_CODE_POINTS = [
  0x011e, 0x011f, 0x0130, 0x0131, 0x015e, 0x015f, 0x20ba, 0x0306, 0x0307, 0x0327,
];

const fonts = [
  {
    source: "node_modules/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2",
    out: "inter-turkish-wght-normal.woff2",
  },
  {
    source: "node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-ext-wght-normal.woff2",
    out: "jetbrains-mono-turkish-wght-normal.woff2",
  },
];

const text = String.fromCodePoint(...TURKISH_CODE_POINTS);
await mkdir(outDir, { recursive: true });
for (const font of fonts) {
  const input = await readFile(path.join(root, font.source));
  const output = await subsetFont(input, text, { targetFormat: "woff2" });
  await writeFile(path.join(outDir, font.out), output);
  console.log(`${font.out}: ${input.length} -> ${output.length} bytes`);
}
