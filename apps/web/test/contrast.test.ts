/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { contrast } from "../src/color.ts";

// Vitest hands back an empty string for an imported stylesheet, so this reads the file.
const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
const [light = "", dark = ""] = css.split("@media");
const tokens = (block: string) =>
  Object.fromEntries([...block.matchAll(/--([a-z-]+): (#[0-9a-f]{6});/g)].map(([, name, hex]) => [name, hex ?? ""]));

const PAIRS = [
  ["graphite", "enclosure"],
  ["graphite", "panel"],
  ["dust", "enclosure"],
  ["dust", "panel"],
  ["tape", "enclosure"],
  ["on-label", "tape"],
  ["on-label", "stop"],
] as const;

describe.each([
  ["light", tokens(light)],
  ["dark", tokens(dark)],
])("%s theme", (_, theme) => {
  test.each(PAIRS)("%s text on %s meets 4.5 to 1", (text, ground) => {
    expect(contrast(theme[text] ?? "", theme[ground] ?? "")).toBeGreaterThanOrEqual(4.5);
  });
});
