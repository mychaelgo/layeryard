import type { Printer } from "@layeryard/core";
import { describe, expect, test } from "vitest";
import { summarise } from "../src/summary.ts";
import { NOW, ZONE, doing, failed, finished, idle, job, offline, paused, plain, printer, printing } from "./printers.ts";

const say = (...printers: Printer[]) => {
  const { heading, sentence } = summarise(printers, NOW, ZONE);
  return [heading, plain(sentence)];
};
const pausedBy = (name: string, reason: string) => doing(name, { kind: "paused", reason, job: job() });

test("the approved picture", () => {
  expect(say(printing("X2D", 341), printing("U1", 72), pausedBy("Kobra X", "Slot 2 ran out of filament"))).toEqual([
    "Kobra X needs filament",
    "The other two are printing. U1 is free at 14:20.",
  ]);
});

describe("the heading", () => {
  test("has its own words for each need", () => {
    expect(say(paused("U1"))).toEqual(["U1 is paused", ""]);
    expect(say(failed("U1"))).toEqual(["U1 failed", ""]);
    expect(say(finished("U1"))).toEqual(["U1 has a plate to clear", ""]);
    expect(say(offline("U1"))).toEqual(["U1 is offline", ""]);
  });

  test("calls for filament only when it ran out", () => {
    expect(say(pausedBy("U1", "Filament ran out"))[0]).toBe("U1 needs filament");
    expect(say(pausedBy("U1", "Filament is clumped on the nozzle"))[0]).toBe("U1 is paused");
  });

  test("names printers that share a need together, and counts them beyond three", () => {
    expect(say(finished("A"), finished("B"))[0]).toBe("A and B have plates to clear");
    expect(say(offline("A"), offline("B"), offline("C"), offline("D"))[0]).toBe("4 printers are offline");
  });
});

describe("the sentence", () => {
  test("goes on to the other printers that need a person", () => {
    expect(say(failed("B"), finished("C"), paused("A"))).toEqual(["A is paused", "B failed and C has a plate to clear."]);
    expect(say(paused("A"), failed("B"), failed("C"), offline("D"), offline("E"))[1]).toBe("4 more printers need you.");
  });

  test("when nothing needs a person", () => {
    expect(say(printing("U1", 72))).toEqual(["Nothing needs you", "U1 is printing. It is free at 14:20."]);
    expect(say(printing("A", 72), printing("B", 800))[1]).toBe("Both are printing. A is free at 14:20.");
    expect(say(printing("A", 800), printing("B", 801), printing("C", 802))[1]).toBe(
      "All three are printing. A is free tomorrow at 02:28.",
    );
  });

  test("names the printers that are free now", () => {
    expect(say(idle("A"), printing("B", 5))[1]).toBe("A is free now.");
    expect(say(idle("A"), idle("B"))[1]).toBe("A and B are free now.");
    expect(say(idle("A"), idle("B"), idle("C"), idle("D"))[1]).toBe("4 printers are free now.");
  });

  test("an overdue or unknown finish", () => {
    expect(say(printing("A", 0))[1]).toBe("A is printing. It is free any minute.");
    expect(say(printing("A", null))[1]).toBe("A is printing.");
  });
});

test("no printers, and printers that have said nothing yet", () => {
  expect(say()[0]).toBe("No printers yet");
  expect(say(printer("A"))).toEqual(["Waiting for the first report", ""]);
});
