/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { contrast, tintFor } from "../src/color.ts";

// Vitest hands back an empty string for an imported stylesheet, so this reads the file.
const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
const [light = "", dark = ""] = css.split("@media");
const tokens = (block: string) =>
  Object.fromEntries([...block.matchAll(/--([a-z-]+): (#[0-9a-f]{6});/g)].map(([, name, hex]) => [name, hex ?? ""]));

const TEXT = [
  ["ink", "page"],
  ["ink", "surface"],
  ["ink", "fill"],
  ["ink", "selected"],
  ["quiet", "page"],
  ["quiet", "surface"],
  ["attention", "surface"],
  ["attention", "page"],
  ["on-action", "action"],
  ["on-attention", "attention"],
  ["on-selected", "selected"],
  ["on-disabled", "disabled"],
] as const;

/** Lines that carry meaning: field outlines, the focus ring and the progress bar. */
const SHAPES = [
  ["field-line", "surface"],
  ["focus", "surface"],
  ["focus", "page"],
  ["action", "line"],
  ["attention", "line"],
] as const;

/** Every sixth of the colour circle, pale to dark, with the neutrals. */
const FILAMENTS = ["ff", "a0", "40"].flatMap((high) =>
  ["00", "20"].flatMap((low) => [
    `#${high}${low}${low}`,
    `#${high}${high}${low}`,
    `#${low}${high}${low}`,
    `#${low}${high}${high}`,
    `#${low}${low}${high}`,
    `#${high}${low}${high}`,
  ]),
);

describe.each([
  ["light", tokens(light)],
  ["dark", tokens(dark)],
] as const)("%s theme", (name, theme) => {
  const ratio = (a: string, b: string) => contrast(theme[a] ?? "", theme[b] ?? "");

  test.each(TEXT)("%s text on %s meets 4.5 to 1", (text, ground) => {
    expect(ratio(text, ground)).toBeGreaterThanOrEqual(4.5);
  });

  test.each(SHAPES)("%s against %s meets 3 to 1", (shape, ground) => {
    expect(ratio(shape, ground)).toBeGreaterThanOrEqual(3);
  });

  test.each([...FILAMENTS, "#000000", "#808080", "#ffffff"])("the outline and the label stand out on the stage of %s", (filament) => {
    const stage = tintFor([filament])[name];
    expect(contrast(theme["ghost"] ?? "", stage)).toBeGreaterThanOrEqual(3);
    expect(contrast(theme["ink"] ?? "", stage)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme["attention"] ?? "", stage)).toBeGreaterThanOrEqual(3);
  });
});
