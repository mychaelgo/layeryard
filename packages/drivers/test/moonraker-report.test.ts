import { describe, expect, test } from "vitest";
import { PrinterReport } from "@layeryard/core";
import { type KlipperState, mergeStatus, toReport } from "../src/moonraker/report.ts";
import { brokenByOddParts } from "./moonraker-harness.ts";
import u1 from "./fixtures/moonraker-u1-printing.json" with { type: "json" };

const report = (...updates: object[]): PrinterReport =>
  PrinterReport.parse(toReport(updates.reduce<KlipperState>(mergeStatus, mergeStatus({}, u1)), "1.2.3"));

test("a printing U1 has four nozzles, one spool each, and a chamber", () => {
  expect(report()).toEqual({
    activity: {
      kind: "printing",
      job: {
        name: "Cable clip x24",
        progressPct: 40,
        layer: { current: 112, total: 240 },
        remainingSeconds: 5400,
        usesSlots: ["spool-1", "spool-2"],
      },
    },
    tools: [
      { id: "t1", label: "T1", nozzleDiameterMm: 0.4, temperature: { current: 220.14, target: 220 }, loadedSlot: "spool-1" },
      { id: "t2", label: "T2", nozzleDiameterMm: 0.4, temperature: { current: 219.8, target: 220 }, loadedSlot: "spool-2" },
      { id: "t3", label: "T3", nozzleDiameterMm: 0.6, temperature: { current: 151.2, target: 150 }, loadedSlot: "spool-3" },
      { id: "t4", label: "T4", nozzleDiameterMm: 0.4, temperature: { current: 31, target: 0 }, loadedSlot: null },
    ],
    feeders: [
      holder(1, {
        material: "PLA",
        name: "Snapmaker PLA SnapSpeed",
        colors: ["#f26b21", "#d9b23c"],
        remainingPct: null,
      }),
      holder(2, { material: "PETG", name: "Generic PETG", colors: ["#23262b"], remainingPct: null }),
      holder(3, null),
      holder(4, null),
    ],
    bed: { current: 60.02, target: 60 },
    chamber: { current: 38, target: 0 },
    firmware: "1.2.3",
  });
});

function holder(number: number, filament: object | null) {
  return {
    id: `holder-${number}`,
    kind: "spool-holder",
    label: `Spool holder ${number}`,
    humidityPct: null,
    slots: [{ id: `spool-${number}`, label: `T${number}`, filament, reaches: [`t${number}`] }],
  };
}

test("an update changes only the attributes it names", () => {
  const after = report({ extruder: { temperature: 215 } }, { display_status: { progress: 0.5 } });
  expect(after.tools[0]?.temperature).toEqual({ current: 215, target: 220 });
  expect(after.tools[1]).toEqual(report().tools[1]);
  expect(after.activity).toMatchObject({ kind: "printing", job: { progressPct: 50, name: "Cable clip x24" } });
});

test("no report is made before every temperature is known", () => {
  expect(toReport(mergeStatus({}, { heater_bed: { temperature: 20 } }), null)).toBeNull();
  expect(toReport(mergeStatus(mergeStatus({}, u1), { extruder2: { temperature: null } }), null)).toBeNull();
});

test("no odd value in an update can crash the driver or make a false report", () => {
  const before = mergeStatus({}, u1);
  expect(brokenByOddParts(u1, (odd) => toReport(mergeStatus(before, odd), null))).toEqual([]);
});

test("a Klipper printer without Snapmaker's objects reports one nozzle and no filament", () => {
  const { webhooks, print_stats, extruder, heater_bed } = u1;
  const plain = PrinterReport.parse(
    toReport(mergeStatus({}, { webhooks, print_stats, extruder: { ...extruder, nozzle_diameter: null }, heater_bed }), null),
  );
  expect(plain.feeders).toEqual([]);
  expect(plain.chamber).toBeNull();
  expect(plain.tools).toMatchObject([{ label: "Nozzle", nozzleDiameterMm: null, loadedSlot: null }]);
});

describe("activity", () => {
  const activity = (stats: object, machine = 0, webhooks = {}) =>
    report({ print_stats: stats, machine_state_manager: { main_state: machine }, webhooks }).activity;

  test("standby is idle only while the machine is idle too", () => {
    expect(activity({ state: "standby" })).toEqual({ kind: "idle" });
    expect(activity({ state: "standby" }, 3)).toMatchObject({ kind: "preparing", job: { name: "Levelling the bed" } });
    expect(activity({ state: "standby" }, 7)).toMatchObject({ kind: "failed" });
    expect(activity({ state: "standby" }, 99)).toMatchObject({
      kind: "failed",
      reason: expect.stringContaining("does not know: machine state 99"),
    });
  });

  test("a print that has pushed out no filament yet is preparing", () => {
    expect(activity({ print_duration: 0 })).toMatchObject({ kind: "preparing", job: { remainingSeconds: null } });
  });

  test("a pause carries the printer's own message", () => {
    expect(activity({ state: "paused", message: "Filament ran out" })).toMatchObject({
      kind: "paused",
      reason: "Filament ran out",
    });
  });

  test("ended prints are told apart", () => {
    expect(activity({ state: "complete" })).toMatchObject({ kind: "finished", job: { progressPct: 100 } });
    expect(activity({ state: "cancelled" })).toMatchObject({ kind: "failed", reason: "The print was cancelled" });
    expect(activity({ state: "error", message: "Nozzle too cold" })).toMatchObject({ reason: "Nozzle too cold" });
  });

  test("an unknown or missing state is never idle", () => {
    expect(activity({ state: "dancing" })).toMatchObject({
      kind: "failed",
      reason: expect.stringContaining("does not know: dancing"),
    });
    expect(activity({ state: null })).toMatchObject({ kind: "failed" });
    expect(activity({ state: "standby" }, 0, { state: "shutdown", state_message: "MCU lost\nmore" })).toMatchObject({
      kind: "failed",
      reason: expect.stringContaining("MCU lost"),
    });
  });
});
