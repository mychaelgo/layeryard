import type { Feeder, PrinterReport, Slot, Tool } from "@layeryard/core";
import { listNames } from "./summary.ts";

/** Slots that sit side by side and reach the same tools. */
export type SpoolGroup = { id: string; feeds: string; slots: { slot: Slot; label: string }[] };
/** One feeder, or all the plain spool holders of a printer together. `caption` covers every group in it. */
export type SpoolBlock = { id: string; caption: string | null; groups: SpoolGroup[] };

export function spoolBlocks(report: PrinterReport): SpoolBlock[] {
  const holders = report.feeders.filter((feeder) => feeder.kind === "spool-holder");
  const boxes = report.feeders.filter((feeder) => feeder.kind !== "spool-holder");
  const blocks: SpoolBlock[] = boxes.map((feeder) => ({
    id: feeder.id,
    caption: null,
    groups: byReach(feeder).map((slots) => ({
      id: slots[0]?.id ?? feeder.id,
      feeds: `${feeder.label} feeds ${reachOf(slots[0], report.tools)}`,
      slots: slots.map((slot) => ({ slot, label: slot.label })),
    })),
  }));
  if (holders.length > 0) blocks.push(holderBlock(holders, report.tools));
  return blocks;
}

/** A spool holder is known by the toolhead it feeds, so it takes that name when there is one spool for each. */
function holderBlock(holders: Feeder[], tools: Tool[]): SpoolBlock {
  const slots = holders.flatMap((feeder) => feeder.slots);
  const reached = slots.map((slot) => slot.reaches.join(" "));
  const oneEach =
    slots.length > 1 && slots.every((slot) => slot.reaches.length === 1) && new Set(reached).size === slots.length;
  if (oneEach) {
    return {
      id: "spool-holders",
      caption: "Each spool feeds its own toolhead",
      groups: slots.map((slot) => ({
        id: slot.id,
        feeds: "",
        slots: [{ slot, label: toolNames(slot, tools)[0] ?? slot.label }],
      })),
    };
  }
  return {
    id: "spool-holders",
    caption: null,
    groups: holders.flatMap((feeder) =>
      byReach(feeder).map((group) => ({
        id: group[0]?.id ?? feeder.id,
        feeds: `${feeder.label} feeds ${reachOf(group[0], tools)}`,
        slots: group.map((slot) => ({ slot, label: slot.label })),
      })),
    ),
  };
}

function byReach(feeder: Feeder): Slot[][] {
  const groups = new Map<string, Slot[]>();
  for (const slot of feeder.slots) {
    const key = slot.reaches.toSorted().join(" ");
    groups.set(key, [...(groups.get(key) ?? []), slot]);
  }
  return [...groups.values()];
}

function toolNames(slot: Slot | undefined, tools: Tool[]): string[] {
  return tools.filter((tool) => slot?.reaches.includes(tool.id)).map((tool) => tool.label);
}

function reachOf(slot: Slot | undefined, tools: Tool[]): string {
  const names = toolNames(slot, tools);
  if (names.length < tools.length) return listNames(names.map(inSentence));
  if (tools.length === 1) return "the nozzle";
  return tools.length === 2 ? "both nozzles" : `all ${tools.length} nozzles`;
}

/** "Left nozzle" reads as "the left nozzle", while a name such as "T1" stays as it is. */
function inSentence(tool: string): string {
  return / nozzle$/i.test(tool) ? `the ${tool.toLowerCase()}` : tool;
}

/** What is printed under a spool. No amount when the printer cannot measure it. */
export function slotText({ filament }: Slot): { material: string; amount: string | null } {
  if (!filament) return { material: "Empty", amount: null };
  return {
    material: filament.material,
    amount: filament.remainingPct === null ? null : `${Math.round(filament.remainingPct)}%`,
  };
}

/** The same for a screen reader, which cannot see the colour or the ring. */
export function slotSentence({ filament }: Slot): string {
  if (!filament) return "empty";
  const what = filament.name ?? filament.material;
  const left = filament.remainingPct === null ? "amount not known" : `${Math.round(filament.remainingPct)}% left`;
  return `${what}, ${left}`;
}
