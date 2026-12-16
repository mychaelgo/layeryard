import { type Attention, type Printer, attentionFor } from "@layeryard/core";
import { availabilityOf, inOrderOfNeed } from "./order.ts";
import { atTime } from "./time.ts";
import { needsFilament } from "./words.ts";

/** Beyond this many names a sentence gives a count, because a list of names stops being a summary. */
const NAMED = 3;

type Need = Attention["kind"] | "filament";

const CLAUSE: Record<Need, (who: string, many: boolean) => string> = {
  filament: (who, many) => `${who} ${many ? "need" : "needs"} filament`,
  paused: (who, many) => `${who} ${many ? "are" : "is"} paused`,
  failed: (who) => `${who} failed`,
  "clear-plate": (who, many) => `${who} ${many ? "have plates" : "has a plate"} to clear`,
  offline: (who, many) => `${who} ${many ? "are" : "is"} offline`,
};

/** The heading says what to do first. The sentence covers the other printers. */
export type Summary = { heading: string; sentence: string };

export function summarise(printers: readonly Printer[], now: number, zone?: string): Summary {
  if (printers.length === 0) {
    return { heading: "No printers yet", sentence: "Add the first one to see what it is doing." };
  }
  const [first, ...others] = needsOf(printers);
  const fine = printers.filter((printer) => !attentionFor(printer));
  const heading = first
    ? clauseOf(first)
    : printers.some((printer) => printer.report)
      ? "Nothing needs you"
      : "Waiting for the first report";
  return {
    heading,
    sentence: [otherNeeds(others), running(fine, first !== undefined), nextFree(fine, now, zone)].filter(Boolean).join(" "),
  };
}

type Group = { need: Need; names: string[] };

/** In the order of the panels, so the heading is always about the first one. */
function needsOf(printers: readonly Printer[]): Group[] {
  const groups = new Map<Need, string[]>();
  for (const printer of inOrderOfNeed(printers)) {
    const attention = attentionFor(printer);
    if (!attention) continue;
    const need = attention.kind === "paused" && needsFilament(attention.reason) ? "filament" : attention.kind;
    groups.set(need, [...(groups.get(need) ?? []), printer.name]);
  }
  return [...groups].map(([need, names]) => ({ need, names }));
}

function clauseOf({ need, names }: Group): string {
  return CLAUSE[need](names.length > NAMED ? `${names.length} printers` : listNames(names), names.length > 1);
}

function otherNeeds(groups: readonly Group[]): string {
  const count = groups.reduce((sum, { names }) => sum + names.length, 0);
  if (count === 0) return "";
  if (count > NAMED) return `${count} more printers need you.`;
  return `${listNames(groups.map(clauseOf))}.`;
}

/** Says nothing about a mix, because the time that follows names the one that matters. */
function running(fine: readonly Printer[], othersNeedYou: boolean): string {
  const busy = fine.filter(({ report }) => report?.activity.kind === "printing" || report?.activity.kind === "preparing");
  if (busy.length < fine.length || fine.length === 0) return "";
  const [only] = fine;
  if (only && fine.length === 1) return `${only.name} is printing.`;
  if (othersNeedYou) return `The other ${inWords(fine.length)} are printing.`;
  return fine.length === 2 ? "Both are printing." : `All ${inWords(fine.length)} are printing.`;
}

function nextFree(fine: readonly Printer[], now: number, zone?: string): string {
  const free = fine.filter((printer) => availabilityOf(printer).kind === "now").map(({ name }) => name);
  if (free.length > 0) {
    const who = free.length > NAMED ? `${free.length} printers` : listNames(free);
    return `${who} ${free.length > 1 ? "are" : "is"} free now.`;
  }
  const next = inOrderOfNeed(fine)[0];
  const when = next && availabilityOf(next);
  if (when?.kind !== "at") return "";
  const who = fine.length === 1 ? "It" : next?.name;
  return `${who} is free ${when.at <= now ? "any minute" : atTime(when.at, now, zone)}.`;
}

export function listNames(names: readonly string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

const WORDS = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

export function inWords(count: number): string {
  return WORDS[count] ?? String(count);
}
