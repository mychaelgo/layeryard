import { describe, expect, test } from "vitest";
import { PrinterReport } from "@layeryard/core";
import { toReport } from "../src/kobra-lan/report.ts";
import { type KobraState, emptyState, mergeReport } from "../src/kobra-lan/state.ts";
import infoPrinting from "./fixtures/kobra-lan-info-printing.json" with { type: "json" };
import spools from "./fixtures/kobra-lan-spools.json" with { type: "json" };
import { brokenByOddParts } from "./moonraker-harness.ts";

type Message = [kind: string, report: object];
const merge = (state: KobraState, ...messages: Message[]) =>
  messages.reduce((before, [kind, report]) => mergeReport(before, kind, { ...report }) ?? before, state);
const printing = merge(emptyState, ["info", infoPrinting], ["multiColorBox", spools]);
const report = (...messages: Message[]): PrinterReport => PrinterReport.parse(toReport(merge(printing, ...messages)));

const job = { filename: "Shop sign.gcode", taskid: "700" };
const print = (state: string, extra: object = {}, data: object = job): Message => ["print", { type: "print", action: "start", state, data, ...extra }];
const info = (data: object): Message => ["info", { type: "info", action: "query", data }];

test("a printing Kobra X has one nozzle fed by an ACE", () => {
  const slot = (number: number, filament: object | null) => ({
    id: `ace-${number}`,
    label: String(number),
    filament,
    reaches: ["nozzle"],
  });
  expect(report()).toEqual({
    activity: {
      kind: "printing",
      job: { name: "Shop sign", progressPct: 37, layer: { current: 55, total: 150 }, remainingSeconds: 4140, usesSlots: [] },
    },
    tools: [
      { id: "nozzle", label: "Nozzle", nozzleDiameterMm: null, temperature: { current: 214, target: 215 }, loadedSlot: "ace-2" },
    ],
    feeders: [
      {
        id: "ace",
        kind: "ace",
        label: "ACE",
        humidityPct: 31,
        slots: [
          slot(1, { material: "PLA", name: null, colors: ["#c8102e"], remainingPct: 12 }),
          slot(2, { material: "PLA", name: null, colors: ["#f3e9d2", "#1b2a4a"], remainingPct: 67 }),
          slot(3, null),
          slot(4, { material: "PETG", name: null, colors: ["#f5c400"], remainingPct: null }),
        ],
      },
    ],
    bed: { current: 60, target: 60 },
    chamber: null,
    firmware: "2.0.0-test",
  });
});

describe("partial updates", () => {
  test("temperatures and progress change only what they name", () => {
    const next = report(
      ["tempature", { data: { curr_nozzle_temp: 210 } }],
      print("printing", {}, { ...job, progress: 38, curr_layer: 56 }),
    );
    expect(next.tools[0]?.temperature).toEqual({ current: 210, target: 215 });
    expect(next.activity).toMatchObject({ job: { progressPct: 38, layer: { current: 56, total: 150 }, remainingSeconds: 4140 } });
  });

  test("a report about one slot leaves the other slots and boxes alone", () => {
    const box = { id: 0, slots: [{ index: 2, status: 5 }] };
    const next = report(["multiColorBox", { action: "autoUpdate", data: { multi_color_box: [box] } }]);
    expect(next.feeders[0]?.slots.map((slot) => slot.filament?.material)).toEqual(["PLA", "PLA", "PLA", "PETG"]);
    const second = { id: 1, slots: [{ index: 0, status: 5, type: "ABS", color: [0, 0, 0] }] };
    const two = report(["multiColorBox", { action: "autoUpdate", data: { multi_color_box: [second] } }]);
    expect(two.feeders.map((feeder) => feeder.label)).toEqual(["ACE", "ACE 2"]);
    expect(two.feeders[1]?.slots[0]?.id).toBe("ace2-1");
  });

  test("a full answer with no boxes clears them, and a refused one does not", () => {
    expect(report(["multiColorBox", { action: "getInfo", data: { multi_color_box: [] } }]).feeders).toEqual([]);
    expect(report(["multiColorBox", { action: "getInfo", state: "failed", data: null }]).feeders).toHaveLength(1);
  });

  test("a new print starts without the last one's layers", () => {
    expect(report(print("preheating", {}, { filename: "Drawer.gcode", taskid: "701" })).activity).toMatchObject({
      kind: "preparing",
      job: { name: "Drawer", progressPct: 0, layer: null, remainingSeconds: null },
    });
  });
});

test("the holder next to an ACE has three direct slots, because the ACE uses the fourth", () => {
  const slots = [0, 1, 2, 3].map((index) => ({ index, status: 5, type: "PLA", color: [1, 2, 3] }));
  const holder = { id: -1, loaded_slot: 0, slots };
  const ace = { id: 0, loaded_slot: -1, slots };
  const boxes = (...list: object[]) => report(["multiColorBox", { action: "getInfo", data: { multi_color_box: list } }]);
  expect(boxes(ace, holder).feeders.map((feeder) => [feeder.kind, feeder.slots.length])).toEqual([
    ["spool-holder", 3],
    ["ace", 4],
  ]);
  expect(boxes(ace, holder).tools[0]?.loadedSlot).toBe("spool-1");
  expect(boxes(holder).feeders[0]?.slots).toHaveLength(4);
});

test("nothing is reported before the state and temperatures are known", () => {
  expect(toReport(emptyState)).toBeNull();
  expect(toReport(merge(emptyState, ["multiColorBox", spools]))).toBeNull();
  expect(toReport(merge(emptyState, info({ state: "free" })))).toBeNull();
});

test("no odd value in a message can crash the driver or make a false report", () => {
  expect(brokenByOddParts(infoPrinting, (odd) => toReport(merge(printing, ["info", odd])))).toEqual([]);
  expect(brokenByOddParts(infoPrinting, (odd) => toReport(merge(printing, ["print", odd])))).toEqual([]);
  expect(brokenByOddParts(spools, (odd) => toReport(merge(printing, ["multiColorBox", odd])))).toEqual([]);
});

describe("activity", () => {
  const activity = (...messages: Message[]) => report(...messages).activity;

  test("idle only when the printer says it is free", () => {
    expect(activity(info({ state: "free" }))).toEqual({ kind: "idle" });
    expect(activity(info({ state: "busy" }))).toMatchObject({ kind: "preparing" });
  });

  test("mid-print levelling is printing, the same word before layer one is preparing", () => {
    expect(activity(print("auto_leveling"))).toMatchObject({ kind: "printing" });
    expect(activity(print("auto_leveling", {}, { ...job, curr_layer: 0 }))).toMatchObject({ kind: "preparing" });
  });

  test("a pause says why", () => {
    expect(activity(print("paused", { code: 10402 }))).toMatchObject({ kind: "paused", reason: "Filament ran out" });
    expect(activity(print("paused", { code: 1, msg: "Door open" }))).toMatchObject({ reason: "Door open" });
  });

  test("a finished print stays finished when the printer calls itself free", () => {
    expect(activity(print("finished"), info({ state: "free" }))).toMatchObject({ kind: "finished", job: { progressPct: 100 } });
    const next = { state: "busy", project: { state: "printing", filename: "Next.gcode" } };
    expect(activity(print("finished"), info(next))).toMatchObject({ kind: "printing", job: { name: "Next" } });
  });

  test("a stop, a failure and a refused request are told apart", () => {
    expect(activity(print("stoped", { code: 10601 }))).toMatchObject({ kind: "failed", reason: "The print was cancelled" });
    expect(activity(print("failed", { code: 11842 }))).toMatchObject({ kind: "failed", reason: expect.stringContaining("tangled") });
    expect(activity(print("failed", { action: "pause", code: 10301 }, {}))).toMatchObject({ kind: "printing" });
  });

  test("a changed setting is not a state", () => {
    const next = report(print("updated", {}, { settings: { target_hotbed_temp: 55, fan_speed_pct: 10 } }));
    expect(next.activity).toEqual(report().activity);
    expect(next.bed).toEqual({ current: 60, target: 55 });
  });

  test("an unknown state is never idle", () => {
    expect(activity(info({ state: "moonwalking" }))).toMatchObject({
      kind: "failed",
      reason: expect.stringContaining("does not know: moonwalking"),
    });
  });
});
