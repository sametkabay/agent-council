// Builds the Turkish-only font subsets in `src/assets/fonts/`.
//
//   node scripts/subset-fonts.ts
//
// Why: the stock Fontsource `latin-ext` files cost 83 KB (Inter) and 15 KB (JetBrains Mono) gzip,
// and every Turkish page needs them for ğ Ğ ş Ş ı İ. Everything else in `latin-ext` is not used by
// the UI. The subset keeps the variable weight axis (`wght`) and only these code points:
//   U+011E U+011F  Ğ ğ        U+015E U+015F  Ş ş        U+0130  İ
//   U+20BA         ₺ (Inter only: JetBrains Mono has no glyph for it)
// (Ç ç Ö ö Ü ü â î û, ı and the typographic quotes already live in the stock `latin` file.)
// The code points of each font are exactly the `unicode-range` of its `@font-face` in
// `src/styles/fonts.css`, so a character outside the set falls back to the system font instead of
// downloading another file. Keep the two in step: a code point in one and not the other is either
// dead weight in the file or a glyph the browser never asks for.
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

const TURKISH_CODE_POINTS = [0x011e, 0x011f, 0x0130, 0x015e, 0x015f];
const LIRA = 0x20ba;

const fonts = [
  {
    source: "node_modules/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2",
    out: "inter-turkish-wght-normal.woff2",
    codePoints: [...TURKISH_CODE_POINTS, LIRA],
  },
  {
    source: "node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-ext-wght-normal.woff2",
    out: "jetbrains-mono-turkish-wght-normal.woff2",
    codePoints: TURKISH_CODE_POINTS,
  },
];

await mkdir(outDir, { recursive: true });
for (const font of fonts) {
  const input = await readFile(path.join(root, font.source));
  const output = await subsetFont(input, String.fromCodePoint(...font.codePoints), { targetFormat: "woff2" });
  await writeFile(path.join(outDir, font.out), output);
  console.log(`${font.out}: ${input.length} -> ${output.length} bytes`);
}
