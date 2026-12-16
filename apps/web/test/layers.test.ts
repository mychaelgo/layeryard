import type { Printer } from "@layeryard/core";
import { describe, expect, test } from "vitest";
import { describePicture, jobColors, pictureOf, segmentsOf, stackOf } from "../src/layers.ts";
import { doing, idle, job, offline, printer, report } from "./printers.ts";

describe("the stack", () => {
  const sizes = [40, 64, 96, 144, 200];

  test.each(sizes)("sits on the plate and on whole pixels at %i px", (size) => {
    const { laid, sheet, envelope } = stackOf({ done: 0.47, layers: 240 }, size);
    expect((laid[0]?.y ?? 0) + (laid[0]?.height ?? 0)).toBe(sheet.y);
    for (const { x, y, width, height } of [...laid, sheet, envelope]) {
      expect([x, y, width, height].every(Number.isInteger)).toBe(true);
    }
  });

  test.each(sizes)("is as tall as the job is far along at %i px", (size) => {
    for (const done of [0.1, 0.5, 0.9]) {
      const { laid, envelope } = stackOf({ done, layers: 240 }, size);
      const height = laid.reduce((sum, course) => sum + course.height, 0);
      expect(Math.abs(height / envelope.height - done)).toBeLessThan(1 / 9);
    }
  });

  test.each(sizes)("leaves the nozzle inside the drawing at %i px", (size) => {
    const { tip, nozzle } = stackOf({ done: 0.999, layers: 240 }, size);
    expect((tip?.y ?? 0) - nozzle.height).toBeGreaterThanOrEqual(0);
  });

  test("an unstarted job has no layers but shows where the first will go", () => {
    const { laid, tip, sheet } = stackOf({ done: 0, layers: 240 }, 40);
    expect(laid).toEqual([]);
    expect(tip?.y).toBeLessThan(sheet.y);
  });

  test("a complete job fills its outline and lets go of the nozzle", () => {
    const { laid, tip, envelope } = stackOf({ done: 1, layers: 240 }, 40);
    expect(laid.at(-1)?.y).toBe(envelope.y);
    expect(tip).toBeNull();
  });

  test("a job of three layers is drawn as three", () => {
    expect(stackOf({ done: 1, layers: 3 }, 144).laid).toHaveLength(3);
  });
});

test("several colours share each layer without a gap", () => {
  const envelope = { x: 10, y: 0, width: 60, height: 60 };
  for (const index of [0, 1, 2, 3]) {
    const parts = segmentsOf(index, ["red", "white", "black"], envelope, 4);
    expect(parts[0]?.x).toBe(10);
    expect(parts.every((part) => part.width > 0)).toBe(true);
    expect(parts.reduce((sum, part) => sum + part.width, 0)).toBe(60);
  }
});

describe("colours", () => {
  const spool = (id: string, ...colors: string[]) => ({
    id,
    label: id,
    filament: { material: "PLA", name: null, colors, remainingPct: null },
    reaches: ["n"],
  });
  const feeders = [
    { id: "ace", kind: "ace" as const, label: "ACE", humidityPct: null, slots: [spool("1", "#ff0000"), spool("2", "#ffffff", "#000000")] },
  ];
  const tool = (id: string, loadedSlot: string | null) => ({
    id,
    label: id,
    nozzleDiameterMm: null,
    temperature: { current: 0, target: 0 },
    loadedSlot,
  });
  const colorsOf = (subject: Printer) => {
    const activity = subject.report?.activity;
    if (!subject.report || activity?.kind !== "printing") throw new Error("Not printing");
    return jobColors(subject.report, activity.job);
  };
  const withTools = (tools: ReturnType<typeof tool>[], usesSlots: string[]) =>
    printer("P", { report: report({ kind: "printing", job: job({ usesSlots }) }, { feeders, tools }) });

  test("come from the slots the job uses", () => {
    expect(colorsOf(withTools([tool("n", "1")], ["2"]))).toEqual(["#ffffff", "#000000"]);
  });

  test("fall back to the loaded slot when there is only one nozzle to ask", () => {
    expect(colorsOf(withTools([tool("n", "1")], []))).toEqual(["#ff0000"]);
  });

  test("stay unknown when several nozzles are loaded and the job does not say", () => {
    expect(colorsOf(withTools([tool("n", "1"), tool("m", "2")], []))).toEqual([]);
  });
});

describe("what the drawing claims", () => {
  test("a printer that never reported does not get an empty plate", () => {
    expect(pictureOf(offline("P")).kind).toBe("unknown");
    expect(pictureOf(idle("P")).kind).toBe("bare-plate");
  });

  test("an offline printer is drawn as last known", () => {
    const picture = pictureOf(offline("P", report({ kind: "printing", job: job() })));
    expect(picture).toMatchObject({ kind: "stack", state: "last-known" });
    expect(describePicture(picture)).toMatch(/^Last known state\./);
  });

  test("the words say it is not the shape of the part", () => {
    expect(describePicture(pictureOf(doing("P", { kind: "printing", job: job() })))).toBe(
      "A plain block, 46% built. It shows progress, not the shape of the part.",
    );
  });
});
