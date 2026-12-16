import type { PrinterReport } from "@layeryard/core";
import { expect, test } from "vitest";
import { slotSentence, slotText, spoolBlocks } from "../src/spools.ts";
import { doing, printer, report } from "./printers.ts";

const tool = (id: string, label: string) => ({
  id,
  label,
  nozzleDiameterMm: null,
  temperature: { current: 0, target: 0 },
  loadedSlot: null,
});
const slot = (id: string, ...reaches: string[]) => ({ id, label: id.toUpperCase(), filament: null, reaches });

function read(more: Parameters<typeof report>[1]): PrinterReport {
  const subject = printer("P", { report: report({ kind: "idle" }, more) });
  if (!subject.report) throw new Error("No report");
  return subject.report;
}

const outline = (subject: PrinterReport) =>
  spoolBlocks(subject).map(({ caption, groups }) => ({
    caption,
    groups: groups.map(({ feeds, slots }) => [feeds, slots.map(({ label }) => label).join(" ")]),
  }));

test("four slots into one nozzle", () => {
  const ace = { id: "ace", kind: "ace" as const, label: "ACE", humidityPct: null, slots: [slot("1", "n"), slot("2", "n")] };
  expect(outline(read({ feeders: [ace] }))).toEqual([{ caption: null, groups: [["ACE feeds the nozzle", "1 2"]] }]);
});

test("a feeder that reaches both nozzles, and one split between them", () => {
  const tools = [tool("l", "Left nozzle"), tool("r", "Right nozzle")];
  const ams = (slots: ReturnType<typeof slot>[]) => ({ id: "ams", kind: "ams" as const, label: "AMS", humidityPct: null, slots });
  expect(outline(read({ tools, feeders: [ams([slot("a1", "l", "r"), slot("a2", "r", "l")])] }))).toEqual([
    { caption: null, groups: [["AMS feeds both nozzles", "A1 A2"]] },
  ]);
  expect(outline(read({ tools, feeders: [ams([slot("a1", "l"), slot("a2", "r")])] }))).toEqual([
    {
      caption: null,
      groups: [
        ["AMS feeds the left nozzle", "A1"],
        ["AMS feeds the right nozzle", "A2"],
      ],
    },
  ]);
});

test("one spool for each toolhead reads the same from one holder or from several", () => {
  const tools = [tool("t1", "T1"), tool("t2", "T2")];
  const holder = (id: string, ...slots: ReturnType<typeof slot>[]) => ({ id, kind: "spool-holder" as const, label: id, humidityPct: null, slots });
  const expected = [{ caption: "Each spool feeds its own toolhead", groups: [["", "T1"], ["", "T2"]] }];
  expect(outline(read({ tools, feeders: [holder("a", slot("x", "t1"), slot("y", "t2"))] }))).toEqual(expected);
  expect(outline(read({ tools, feeders: [holder("a", slot("x", "t1")), holder("b", slot("y", "t2"))] }))).toEqual(expected);
});

test("a spool says its amount only when the printer measures it", () => {
  const [empty] = read({ feeders: [{ id: "h", kind: "spool-holder", label: "Holder", humidityPct: null, slots: [slot("x", "n")] }] }).feeders[0]?.slots ?? [];
  if (!empty) throw new Error("No slot");
  const filled = (remainingPct: number | null) => ({ ...empty, filament: { material: "PLA", name: "PLA Red", colors: ["#ff0000"], remainingPct } });
  expect(slotText(filled(81.6))).toEqual({ material: "PLA", amount: "82%" });
  expect(slotText(filled(null))).toEqual({ material: "PLA", amount: null });
  expect(slotText(empty)).toEqual({ material: "Empty", amount: null });
  expect(slotSentence(filled(null))).toBe("PLA Red, amount not known");
});

test("a printer with no feeders has no spools", () => {
  const subject = doing("P", { kind: "idle" });
  expect(subject.report && spoolBlocks(subject.report)).toEqual([]);
});
