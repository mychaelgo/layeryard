import type { Printer } from "@layeryard/core";
import { describe, expect, test } from "vitest";
import { summarise } from "../src/summary.ts";
import { NOW, ZONE, failed, finished, idle, offline, paused, plain, printer, printing } from "./printers.ts";

const say = (...printers: Printer[]) => plain(summarise(printers, NOW, ZONE));

test("one paused printer and one that finishes today", () => {
  expect(say(printing("U1", 72), paused("Kobra X"))).toBe("Kobra X is paused. Next printer free at 14:20.");
});

describe("what needs a person", () => {
  test("each kind has its own words", () => {
    expect(say(failed("U1"))).toBe("U1 failed.");
    expect(say(finished("U1"))).toBe("U1 has a plate to clear.");
    expect(say(offline("U1"))).toBe("U1 is offline.");
  });

  test("printers with the same need share a sentence", () => {
    expect(say(paused("A"), paused("B"), failed("C"))).toBe("A and B are paused. C failed.");
    expect(say(finished("A"), finished("B"))).toBe("A and B have plates to clear.");
  });

  test("more than three become a count and the first to go to", () => {
    expect(say(offline("A"), failed("B"), failed("C"), paused("D"))).toBe("4 printers need you, D first.");
  });

  test("nothing", () => {
    expect(say(printing("U1", 72))).toBe("Nothing needs you. Next printer free at 14:20.");
  });
});

describe("when a printer is free", () => {
  test("now", () => {
    expect(say(idle("A"), printing("B", 5))).toBe("Nothing needs you. A is free now.");
    expect(say(idle("A"), idle("B"))).toBe("Nothing needs you. A and B are free now.");
    expect(say(idle("A"), idle("B"), idle("C"), idle("D"))).toBe("Nothing needs you. 4 printers are free now.");
  });

  test("after midnight", () => {
    expect(say(printing("A", 800))).toBe("Nothing needs you. Next printer free tomorrow at 02:28.");
  });

  test("overdue", () => {
    expect(say(printing("A", 0))).toBe("Nothing needs you. Next printer free any minute.");
  });

  test("not known", () => {
    expect(say(printing("A", null))).toBe("Nothing needs you.");
  });
});

test("no printers, and printers that have said nothing yet", () => {
  expect(say()).toBe("No printers are set up yet.");
  expect(say(printer("A"))).toBe("Waiting for the first report.");
});
