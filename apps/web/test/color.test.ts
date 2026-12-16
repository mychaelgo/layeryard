import { expect, test } from "vitest";
import { contrast, paintFor, tintFor } from "../src/color.ts";

test("black, white and grey filament get one neutral stage, and so does an unknown one", () => {
  const neutral = tintFor([]);
  for (const hex of ["#000000", "#ffffff", "#f3f3ee", "#2a2d33", "#8c9096"]) expect(tintFor([hex])).toEqual(neutral);
});

test("the stage takes the first filament that has a colour", () => {
  expect(tintFor(["#ffffff", "#ee6c2b", "#3f7bf0"])).toEqual(tintFor(["#ee6c2b"]));
  expect(tintFor(["#ee6c2b"])).not.toEqual(tintFor(["#3f7bf0"]));
});

test("the layers of black filament can be told apart", () => {
  const { side, face } = paintFor("#000000");
  expect(contrast(side, face)).toBeGreaterThan(1.4);
});
