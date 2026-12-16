import { type ConfigFor, PrinterConfig, PrinterReport } from "@layeryard/core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type DriverEvent, watchPrinter } from "../src/index.ts";
import { MINUTE, machines } from "../src/simulated/machines.ts";
import { report, start, step } from "../src/simulated/simulation.ts";

type Model = ConfigFor<"simulated">["model"];
const models = Object.keys(machines) as Model[];

const after = (model: Model, ms: number): PrinterReport => {
  const machine = machines[model];
  return report(machine, step(machine, start(machine), ms));
};

const kindAt = (model: Model, minutes: number) => after(model, minutes * MINUTE).activity.kind;

const slotsOf = (from: PrinterReport) => from.feeders.flatMap((feeder) => feeder.slots);

function printing(from: PrinterReport) {
  if (from.activity.kind !== "printing") throw new Error(`Expected printing, got ${from.activity.kind}`);
  return from.activity.job;
}

test("the fleet starts with two printers working and one out of filament", () => {
  expect(printing(after("u1", 0)).usesSlots.length).toBeGreaterThan(1);
  expect(kindAt("x2d", 0)).toBe("printing");
  expect(after("kobra-x", 0).activity).toMatchObject({ kind: "paused", reason: "Slot 1 ran out of filament" });
  expect(slotsOf(after("kobra-x", 0))[0]?.filament?.remainingPct).toBe(0);
});

test("each machine keeps its own shape", () => {
  const shape = (model: Model) => {
    const { tools, feeders, chamber } = after(model, 0);
    return {
      tools: tools.map((tool) => tool.id),
      feeders: feeders.map((feeder) => [feeder.kind, feeder.slots.map((slot) => slot.reaches)]),
      chamber: chamber !== null,
    };
  };
  const both = ["left", "right"];
  expect(shape("x2d")).toEqual({ tools: both, feeders: [["ams", [both, both, both, both]]], chamber: true });
  expect(shape("u1")).toEqual({
    tools: ["t1", "t2", "t3", "t4"],
    feeders: [
      ["spool-holder", [["t1"]]],
      ["spool-holder", [["t2"]]],
      ["spool-holder", [["t3"]]],
      ["spool-holder", [["t4"]]],
    ],
    chamber: false,
  });
  expect(shape("kobra-x")).toEqual({
    tools: ["nozzle"],
    feeders: [["ace", [["nozzle"], ["nozzle"], ["nozzle"], ["nozzle"]]]],
    chamber: false,
  });
});

test("the fleet includes an empty slot, a multicolour filament and an unknown amount", () => {
  const slots = models.flatMap((model) => slotsOf(after(model, 0)));
  expect(slots.some((slot) => slot.filament === null)).toBe(true);
  expect(slots.some((slot) => (slot.filament?.colors.length ?? 0) > 1)).toBe(true);
  expect(slots.some((slot) => slot.filament?.remainingPct === null)).toBe(true);
});

test("a minute of printing takes a minute off the job", () => {
  const before = printing(after("u1", 0));
  const later = printing(after("u1", 10 * MINUTE));
  expect(before).toMatchObject({ layer: { current: 113, total: 240 }, remainingSeconds: 72 * 60 });
  expect(later.remainingSeconds).toBe(62 * 60);
  expect(later.progressPct).toBeGreaterThan(before.progressPct);
  expect(later.layer?.current).toBeGreaterThan(113);
});

test("printing uses up the spool, but an unknown amount stays unknown", () => {
  const amounts = (from: PrinterReport) => slotsOf(from).map((slot) => slot.filament?.remainingPct);
  const [t1Before] = amounts(after("u1", 0));
  const [t1After, , t3After] = amounts(after("u1", 60 * MINUTE));
  expect(t1After).toBeLessThan(t1Before ?? 0);
  expect(t3After).toBeNull();
});

test("a finished job waits on the plate, then the next job starts", () => {
  expect(after("x2d", 5 * MINUTE).activity).toMatchObject({
    kind: "finished",
    job: { name: "Camera bracket", progressPct: 100, remainingSeconds: 0, layer: { current: 180, total: 180 } },
  });
  expect(kindAt("x2d", 10)).toBe("idle");
  expect(after("x2d", 12 * MINUTE).activity).toMatchObject({
    kind: "preparing",
    job: { name: "Twisted vase", progressPct: 0, layer: { current: 0 } },
  });
  expect(printing(after("x2d", 15 * MINUTE)).name).toBe("Twisted vase");
});

test("a new spool lets the paused job carry on from where it stopped", () => {
  const paused = after("kobra-x", 9 * MINUTE).activity;
  const resumed = after("kobra-x", 10 * MINUTE);
  expect(paused.kind).toBe("paused");
  expect(printing(resumed)).toEqual("job" in paused && paused.job);
  expect(slotsOf(resumed)[0]?.filament?.remainingPct).toBe(100);
});

test("nozzles heat up before a print and cool down after it", () => {
  const right = (minutes: number) => after("x2d", minutes * MINUTE).tools[1]?.temperature;
  expect(right(0)).toEqual({ current: 245, target: 245 });
  expect(right(6)).toEqual({ current: 185, target: 0 });
  expect(right(15)).toEqual({ current: 220, target: 220 });
});

test.each(models)("%s reports stay valid over two days, however time is sliced", (model) => {
  const machine = machines[model];
  const stepMs = 7 * MINUTE + 13;
  let state = start(machine);
  for (let elapsed = 0; elapsed <= 2 * 24 * 60 * MINUTE; elapsed += stepMs) {
    const now = report(machine, state);
    expect(PrinterReport.parse(now)).toEqual(now);
    expect(now).toEqual(after(model, elapsed));

    const slots = new Map(slotsOf(now).map((slot) => [slot.id, slot]));
    for (const tool of now.tools) {
      if (tool.loadedSlot) expect(slots.get(tool.loadedSlot)?.reaches).toContain(tool.id);
    }
    if ("job" in now.activity) {
      for (const id of now.activity.job?.usesSlots ?? []) expect(slots.get(id)?.filament).not.toBeNull();
    }
    state = step(machine, state, stepMs);
  }
});

const config = PrinterConfig.parse({ id: "x2d", name: "X2D", driver: "simulated", model: "x2d" });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test("the driver reports over time and stops its timer on abort", async () => {
  const events: DriverEvent[] = [];
  const abort = new AbortController();
  const watching = watchPrinter({ config, signal: abort.signal, emit: (event) => events.push(event) });

  vi.advanceTimersByTime(5 * MINUTE);
  expect(events[0]).toEqual({ kind: "connection", connection: { kind: "online" } });
  expect(events[1]).toMatchObject({ kind: "report", report: { activity: { kind: "printing" } } });
  expect(events.at(-1)).toMatchObject({ kind: "report", report: { activity: { kind: "finished" } } });

  abort.abort();
  await watching;
  expect(vi.getTimerCount()).toBe(0);
});

test("a driver started after abort does nothing", async () => {
  const emit = vi.fn();
  await watchPrinter({ config, signal: AbortSignal.abort(), emit });
  expect(emit).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
