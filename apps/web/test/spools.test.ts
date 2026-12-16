import type { PrinterReport } from "@layeryard/core";
import { describe, expect, test } from "vitest";
import { amountText, spoolGroups } from "../src/spools.ts";
import { job, printer, report } from "./printers.ts";

type Raw = Parameters<typeof report>;
type RawFeeder = NonNullable<NonNullable<Raw[1]>["feeders"]>[number];
type RawTool = NonNullable<NonNullable<Raw[1]>["tools"]>[number];

const red = (remainingPct: number | null = 50) => ({ material: "PLA", name: "PLA Red", colors: ["#ff0000"], remainingPct });

const feeder = (kind: RawFeeder["kind"], label: string, slots: Record<string, RawFeeder["slots"][number]["filament"]>): RawFeeder => ({
  id: label,
  kind,
  label,
  humidityPct: null,
  slots: Object.entries(slots).map(([name, filament]) => ({ id: `${label} ${name}`, label: name, filament, reaches: ["n"] })),
});
const tool = (id: string, loadedSlot: string | null): RawTool => ({
  id,
  label: id,
  nozzleDiameterMm: null,
  temperature: { current: 0, target: 0 },
  loadedSlot,
});

function read(feeders: RawFeeder[], more: { tools?: RawTool[]; activity?: Raw[0] } = {}): PrinterReport {
  const { tools = [tool("n", null)], activity = { kind: "idle" } } = more;
  const parsed = printer("P", { report: report(activity, { feeders, tools }) }).report;
  if (!parsed) throw new Error("No report");
  return parsed;
}
const shown = (report: PrinterReport) =>
  spoolGroups(report).map(({ label, spools }) => [label, spools.map((spool) => spool.label).join(" ")]);

const four = (letter = "") =>
  Object.fromEntries([1, 2, 3, 4].map((number) => [`${letter}${number}`, red()]));
const left = feeder("spool-holder", "Left external spool", { External: red() });
const right = feeder("spool-holder", "Right external spool", { External: null });

describe("what shares a line", () => {
  test("a holder with three spools and an ACE with four", () => {
    const holder = feeder("spool-holder", "Spool holder", { 1: red(), 2: red(), 3: red() });
    expect(shown(read([holder, feeder("ace", "ACE", four())]))).toEqual([
      ["Spool holder", "1 2 3"],
      ["ACE", "1 2 3 4"],
    ]);
  });

  test("an AMS, and the two external spools together with their sides", () => {
    expect(shown(read([feeder("ams", "AMS 2 Pro A", four("A")), left, right]))).toEqual([
      ["AMS 2 Pro A", "A1 A2 A3 A4"],
      ["External spools", "Left Right"],
    ]);
  });

  test("two AMS units and an AMS HT, which holds one spool but is a unit of its own", () => {
    const units = [feeder("ams", "AMS A", four("A")), feeder("ams", "AMS B", four("B")), feeder("ams", "AMS HT A", { "HT-A": red() })];
    expect(shown(read(units)).map(([label]) => label)).toEqual(["AMS A", "AMS B", "AMS HT A"]);
  });

  test("one unit keeps its label", () => {
    expect(shown(read([feeder("ace", "ACE", four())]))).toEqual([["ACE", "1 2 3 4"]]);
  });

  test("four holders for one spool each, which have slot labels of their own", () => {
    const holders = [1, 2, 3, 4].map((number) => feeder("spool-holder", `Spool holder ${number}`, { [`T${number}`]: red() }));
    expect(shown(read(holders))).toEqual([["Spool holders", "T1 T2 T3 T4"]]);
  });

  test("a lone external spool, and holders whose names share nothing, stay as reported", () => {
    expect(shown(read([left]))).toEqual([["Left external spool", "External"]]);
    const unlike = [feeder("spool-holder", "Top", { 1: red() }), feeder("spool-holder", "Side", { 1: red() })];
    expect(shown(read(unlike))).toEqual([["Top", "1"], ["Side", "1"]]);
  });
});

test("an empty slot keeps its place", () => {
  const [group] = spoolGroups(read([feeder("ace", "ACE", { 1: red(), 2: null, 3: red() })]));
  expect(group?.spools.map(({ filament }) => filament !== null)).toEqual([true, false, true]);
});

test("a figure is given only when the printer measures it", () => {
  expect([red(81.6), red(null), null].map(amountText)).toEqual(["82%", null, "Empty"]);
});

describe("what the job uses and what is loaded", () => {
  const ace = feeder("ace", "ACE", four());
  const printing = (usesSlots: string[]) => ({ kind: "printing", job: job({ usesSlots }) }) as const;

  test("are told apart", () => {
    const [group] = spoolGroups(read([ace], { tools: [tool("n", "ACE 3")], activity: printing(["ACE 2", "ACE 3"]) }));
    expect(group?.spools.map(({ marked }) => marked)).toEqual([false, true, true, false]);
    expect(group?.loaded).toBe("Slot 3 loaded");
  });

  test("no slot is marked when the printer does not say, as with a Kobra X", () => {
    const [group] = spoolGroups(read([ace], { tools: [tool("n", "ACE 3")], activity: printing([]) }));
    expect(group?.spools.some(({ marked }) => marked)).toBe(false);
    expect(group?.loaded).toBe("Slot 3 loaded");
  });

  test("no slot is marked when the job uses them all, but a screen reader still hears it", () => {
    const [group] = spoolGroups(read([ace], { activity: printing(["ACE 1", "ACE 2", "ACE 3", "ACE 4"]) }));
    expect(group?.spools.some(({ marked }) => marked)).toBe(false);
    expect(group?.spools[0]?.sentence).toContain("used by this job");
  });

  test("loaded is not said when it is true of every spool, or when there is no job", () => {
    const holders = [1, 2].map((number) => feeder("spool-holder", `Spool holder ${number}`, { [`T${number}`]: red() }));
    const tools = [tool("t1", "Spool holder 1 T1"), tool("t2", "Spool holder 2 T2")];
    expect(spoolGroups(read(holders, { tools, activity: printing([]) })).map(({ loaded }) => loaded)).toEqual([null]);
    expect(spoolGroups(read([ace], { tools: [tool("n", "ACE 3")] }))[0]?.loaded).toBeNull();
  });
});

test("a screen reader hears the unit, so slot 1 of the holder is not slot 1 of the ACE", () => {
  const holder = feeder("spool-holder", "Spool holder", { 1: red(0), 2: null });
  const activity = { kind: "printing", job: job({ usesSlots: ["ACE 1"] }) } as const;
  const groups = spoolGroups(
    read([holder, feeder("ace", "ACE", { 1: red(null) }), left, right], { tools: [tool("n", "ACE 1")], activity }),
  );
  expect(groups.flatMap(({ spools }) => spools.map(({ sentence }) => sentence))).toEqual([
    "Spool holder, slot 1, PLA Red, 0% left",
    "Spool holder, slot 2, empty",
    "ACE, PLA Red, amount not known, used by this job, loaded now",
    "Left external spool, PLA Red, 50% left",
    "Right external spool, empty",
  ]);
});
