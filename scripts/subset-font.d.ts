// `subset-font` ships no types; this covers the one call `subset-fonts.ts` makes.
declare module "subset-font" {
  export default function subsetFont(
    font: Uint8Array,
    text: string,
    options?: { targetFormat?: "sfnt" | "woff" | "woff2" },
  ): Promise<Uint8Array>;
}
