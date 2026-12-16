import { expect, test } from "vitest";
import { inOrderOfNeed } from "../src/order.ts";
import { failed, finished, idle, offline, paused, printer, printing } from "./printers.ts";

const names = (printers: Parameters<typeof inOrderOfNeed>[0]) => inOrderOfNeed(printers).map(({ name }) => name);

test("printers that need a person come first, and a paused job comes before the rest", () => {
  expect(names([idle("Idle"), offline("Off"), finished("Full"), failed("Broken"), paused("Paused")])).toEqual([
    "Paused",
    "Broken",
    "Full",
    "Off",
    "Idle",
  ]);
});

test("the rest are ordered by when they are free", () => {
  const silent = printer("Silent");
  expect(names([silent, printing("Unknown", null), printing("Late", 300), printing("Soon", 5), idle("Free")])).toEqual([
    "Free",
    "Soon",
    "Late",
    "Unknown",
    "Silent",
  ]);
});

test("equal printers keep one order whichever way the server lists them", () => {
  const pair = [printing("B", 10), printing("A", 10)];
  expect(names(pair)).toEqual(["A", "B"]);
  expect(names(pair.toReversed())).toEqual(["A", "B"]);
});

test("it leaves the list it was given alone", () => {
  const given = [idle("Idle"), paused("Paused")];
  inOrderOfNeed(given);
  expect(given.map(({ name }) => name)).toEqual(["Idle", "Paused"]);
});
