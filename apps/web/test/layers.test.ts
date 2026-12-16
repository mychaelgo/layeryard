import type { Printer } from "@layeryard/core";
import { describe, expect, test } from "vitest";
import { colorIndexAt, describePicture, jobColors, pictureOf } from "../src/layers.ts";
import { doing, finished, idle, job, offline, printer, report } from "./printers.ts";

describe("how much is drawn", () => {
  const drawn = (progressPct: number, layer: { current: number; total: number } | null = null) => {
    const picture = pictureOf(doing("P", { kind: "printing", job: job({ progressPct, layer }) }));
    if (picture.kind !== "part") throw new Error("Nothing drawn");
    return picture.laid / picture.total;
  };

  test("follows the job", () => {
    expect(drawn(0)).toBe(0);
    expect(drawn(50)).toBeCloseTo(0.5, 1);
  });

  test("shows a layer as soon as there is one, and holds the last until the job is complete", () => {
    expect(drawn(1)).toBeGreaterThan(0);
    expect(drawn(99)).toBeLessThan(1);
  });

  test("a complete job is whole even when the printer stopped counting early", () => {
    const picture = pictureOf(finished("P"));
    expect(picture).toMatchObject({ kind: "part", progress: 1, state: "done" });
    expect(picture.kind === "part" && picture.laid === picture.total).toBe(true);
  });

  test("a job of four layers is drawn as four", () => {
    expect(pictureOf(doing("P", { kind: "printing", job: job({ layer: { current: 2, total: 4 } }) }))).toMatchObject({
      laid: 2,
      total: 4,
    });
  });
});

test.each([1, 2, 3, 4, 16])("all of %i colours appear in a complete part", (colors) => {
  const seen = new Set(Array.from({ length: 26 }, (_, layer) => colorIndexAt(layer, 26, colors)));
  expect(seen.size).toBe(colors);
});

test("four colours still all appear in a part of four layers", () => {
  expect([0, 1, 2, 3].map((layer) => colorIndexAt(layer, 4, 4))).toEqual([0, 1, 2, 3]);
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
    expect(pictureOf(idle("P")).kind).toBe("empty-plate");
  });

  test("its words say only the progress", () => {
    const printing = { kind: "printing", job: job() } as const;
    expect(describePicture(pictureOf(doing("P", printing)))).toBe("46% printed");
    expect(describePicture(pictureOf(offline("P", report(printing))))).toBe("46% printed at the last report");
  });
});
