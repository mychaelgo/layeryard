import { describe, expect, test } from "vitest";
import { PrinterReport } from "@layeryard/core";
import { toReport } from "../src/bambu-lan/report.ts";
import { emptyState, mergeMessage } from "../src/bambu-lan/state.ts";
import { brokenByOddParts } from "./moonraker-harness.ts";
import x2d from "./fixtures/bambu-lan-x2d-printing.json" with { type: "json" };

const after = (...messages: object[]) =>
  [x2d, ...messages].reduce<typeof emptyState>((state, message) => mergeMessage(state, { ...message }) ?? state, emptyState);
const print = (...updates: object[]) => after(...updates.map((update) => ({ print: update })));
const report = (...updates: object[]): PrinterReport => PrinterReport.parse(toReport(print(...updates)));
const filaments = (from: PrinterReport) =>
  Object.fromEntries(from.feeders.flatMap((feeder) => feeder.slots.map((slot) => [slot.id, slot.filament?.material ?? null])));

test("a printing X2D has two nozzles, its AMS units and both external spools", () => {
  const version = { info: { command: "get_version", module: [{ name: "ota", sw_ver: "01.02.00.00", sn: "X" }] } };
  expect(PrinterReport.parse(toReport(after(version)))).toEqual({
    activity: {
      kind: "printing",
      job: {
        name: "Camera bracket",
        progressPct: 63,
        layer: { current: 114, total: 180 },
        remainingSeconds: 2880,
        usesSlots: ["a2", "ht-a"],
      },
    },
    tools: [
      { id: "left", label: "Left nozzle", nozzleDiameterMm: 0.6, temperature: { current: 245, target: 245 }, loadedSlot: "a2" },
      { id: "right", label: "Right nozzle", nozzleDiameterMm: 0.4, temperature: { current: 31, target: 0 }, loadedSlot: "ht-a" },
    ],
    feeders: [
      {
        id: "ams-a",
        kind: "ams",
        label: "AMS 2 Pro A",
        humidityPct: 24,
        slots: [
          {
            id: "a1",
            label: "A1",
            filament: { material: "PLA", name: "PLA Silk+", colors: ["#e05a7a", "#f2a65a"], remainingPct: 41 },
            reaches: ["left"],
          },
          {
            id: "a2",
            label: "A2",
            // This spool has no tag, so the 100 percent the printer sends is a guess.
            filament: { material: "PETG", name: null, colors: ["#1c1d1f"], remainingPct: null },
            reaches: ["left"],
          },
          { id: "a3", label: "A3", filament: null, reaches: ["left"] },
          { id: "a4", label: "A4", filament: null, reaches: ["left"] },
        ],
      },
      {
        id: "ams-ht-a",
        kind: "ams",
        label: "AMS HT A",
        humidityPct: 18,
        slots: [
          {
            id: "ht-a",
            label: "HT-A",
            filament: { material: "PA-CF", name: "PAHT-CF", colors: ["#000000"], remainingPct: 77 },
            reaches: ["right"],
          },
        ],
      },
      holder("ext-left", "Left external spool", "left", {
        material: "TPU",
        name: null,
        colors: ["#ff6a13"],
        remainingPct: null,
      }),
      holder("ext-right", "Right external spool", "right", null),
    ],
    bed: { current: 70.03125, target: 70 },
    chamber: { current: 45, target: 45 },
    firmware: "01.02.00.00",
  });
});

function holder(id: string, label: string, tool: string, filament: object | null) {
  return {
    id: `holder-${id}`,
    kind: "spool-holder",
    label,
    humidityPct: null,
    slots: [{ id, label: "External", filament, reaches: [tool] }],
  };
}

describe("partial updates", () => {
  test("change only what they name, also inside lists", () => {
    const next = report({
      mc_percent: 64,
      device: { extruder: { info: [{ id: 0, temp: 33 }] } },
      ams: { ams: [{ id: "0", tray: [{ id: "0", remain: 40, tag_uid: "", tray_uuid: "" }] }] },
    });
    const before = report();
    expect(next.activity).toMatchObject({ job: { progressPct: 64, name: "Camera bracket" } });
    expect(next.tools[0]).toEqual(before.tools[0]);
    expect(next.tools[1]).toEqual({ ...before.tools[1], temperature: { current: 33, target: 0 } });
    expect(next.feeders[0]?.slots[0]?.filament).toEqual({ ...before.feeders[0]?.slots[0]?.filament, remainingPct: 40 });
    expect(next.feeders.slice(1)).toEqual(before.feeders.slice(1));
  });

  test("a spool that leaves empties its slot", () => {
    const tray = (unit: string, fields: object) => ({ ams: { ams: [{ id: unit, tray: [{ id: "0", ...fields }] }] } });
    expect(filaments(report(tray("0", { tray_type: "" })))).toMatchObject({ a1: null, a2: "PETG" });
    expect(filaments(report(tray("0", { state: 10 })))).toMatchObject({ a1: null, a2: "PETG" });
    expect(filaments(report(tray("128", { state: 9 })))).toMatchObject({ "ht-a": "PA-CF" });
    expect(filaments(report({ ams: { tray_exist_bits: "a" } }))).toMatchObject({ a1: null, a2: "PETG", "ht-a": null });
  });

  test("a printer that is shutting down does not empty every slot", () => {
    const off = report({ ams: { tray_exist_bits: "0", power_on_flag: false } });
    expect(filaments(off)).toEqual(filaments(report()));
    expect(filaments(report({ ams: { tray_exist_bits: "0" } }))).toMatchObject({ a1: null, a2: null });
  });

  test("an AMS disappears only when the printer says it is unplugged", () => {
    expect(report({ ams: { ams: [{ id: "128" }] } }).feeders).toHaveLength(4);
    expect(report({ ams: { ams: [{ id: "128" }], ams_exist_bits: "10" } }).feeders[0]?.id).toBe("ams-ht-a");
    expect(report({ ams: { ams: [], ams_exist_bits: "0" } }).feeders.map((feeder) => feeder.kind)).toEqual([
      "spool-holder",
      "spool-holder",
    ]);
  });

  test("the echo of another program's command is not status", () => {
    expect(mergeMessage(after(), { print: { command: "project_file", gcode_state: "IDLE" } })).toBeNull();
    expect(mergeMessage(after(), { system: { command: "ledctrl" } })).toBeNull();
  });
});

test("each nozzle names the spool it holds, or none", () => {
  const loaded = (right: number, left: number) =>
    report({ device: { extruder: { info: [{ id: 0, snow: right }, { id: 1, snow: left }] } } }).tools.map((tool) => [
      tool.id,
      tool.loadedSlot,
    ]);
  expect(loaded(0xffff, 0xfeff)).toEqual([["left", null], ["right", null]]);
  expect(loaded(0xff00, 0xfe00)).toEqual([["left", "ext-left"], ["right", "ext-right"]]);
});

test("a unit with no fixed nozzle can feed both", () => {
  expect(report({ ams: { ams: [{ id: "0", info: "10E03" }] } }).feeders[0]?.slots[0]?.reaches).toEqual(["left", "right"]);
});

test("nothing is reported before the full status is in", () => {
  expect(toReport(emptyState)).toBeNull();
  const part = mergeMessage(emptyState, { print: { command: "push_status", bed_temper: 25, gcode_state: "IDLE" } });
  expect(part && toReport(part)).toBeNull();
});

test("a field of the wrong type is unknown and leaves the rest alone", () => {
  const odd = report({ layer_num: {}, mc_remaining_time: "soon", hms: "none", vir_slot: 7, mapping: null, new_field: [1] });
  expect(odd.activity).toMatchObject({ kind: "printing", job: { layer: null, remainingSeconds: null, usesSlots: [] } });
});

test("no odd value in a message can crash the driver or make a false report", () => {
  const before = after();
  expect(brokenByOddParts(x2d, (odd) => toReport(mergeMessage(before, { ...odd }) ?? emptyState))).toEqual([]);
  expect(brokenByOddParts(x2d, (odd) => toReport(mergeMessage(emptyState, { ...odd }) ?? emptyState))).toEqual([]);
});

test("a Bambu printer with one nozzle works too", () => {
  const single = mergeMessage(emptyState, {
    print: {
      gcode_state: "IDLE",
      bed_temper: "25.5",
      nozzle_temper: "26",
      nozzle_diameter: "0.4",
      ams: { tray_now: "254", ams: [] },
      vt_tray: { id: "254", tray_type: "PLA", tray_color: "FFFFFFFF", remain: 0 },
    },
  });
  expect(PrinterReport.parse(single && toReport(single))).toMatchObject({
    activity: { kind: "idle" },
    tools: [{ id: "nozzle", nozzleDiameterMm: 0.4, loadedSlot: "ext-left" }],
    feeders: [{ label: "External spool" }],
    chamber: null,
  });
});

describe("activity", () => {
  const activity = (update: object) => report(update).activity;

  test("warming up before the first layer is preparing", () => {
    expect(activity({ gcode_state: "PREPARE" })).toMatchObject({ kind: "preparing" });
    expect(activity({ stg_cur: 2, layer_num: 0 })).toMatchObject({ kind: "preparing" });
    expect(activity({ stg_cur: 4 })).toMatchObject({ kind: "printing" });
  });

  test("a pause says why when the printer does", () => {
    expect(activity({ gcode_state: "PAUSE", stg_cur: 6 })).toMatchObject({ kind: "paused", reason: "Filament ran out" });
    expect(activity({ gcode_state: "PAUSE", print_error: 0x07018011 })).toMatchObject({ reason: "Filament ran out" });
    expect(activity({ gcode_state: "PAUSE", print_error: 0x03004abc })).toMatchObject({
      reason: "The printer shows error 0300-4ABC",
    });
    expect(activity({ gcode_state: "PAUSE" })).toMatchObject({ reason: null });
  });

  test("a cancelled print is told apart from a failed one", () => {
    expect(activity({ gcode_state: "FAILED", print_error: 0x0300400c })).toMatchObject({ reason: "The print was cancelled" });
    const clog = { attr: 0x03000100, code: 0x00018016 };
    expect(activity({ gcode_state: "FAILED", hms: [clog] })).toMatchObject({ reason: "The nozzle or extruder is clogged" });
    expect(activity({ gcode_state: "FAILED" })).toMatchObject({ reason: expect.stringContaining("gives no reason") });
  });

  test("finished and idle", () => {
    expect(activity({ gcode_state: "FINISH", mc_percent: 99 })).toMatchObject({ kind: "finished", job: { progressPct: 100 } });
    expect(activity({ gcode_state: "IDLE" })).toEqual({ kind: "idle" });
  });

  test("an unknown state is never idle", () => {
    expect(activity({ gcode_state: "JUGGLING" })).toMatchObject({
      kind: "failed",
      reason: expect.stringContaining("does not know: JUGGLING"),
    });
  });
});
