import { type Attention, type Printer, attentionFor } from "@layeryard/core";
import { availabilityOf, inOrderOfNeed } from "./order.ts";
import { atTime } from "./time.ts";

/** Beyond this many the sentence names only the first, because a list of names stops being a summary. */
const NAMED = 3;

const CLAUSE: Record<Attention["kind"], (names: string, many: boolean) => string> = {
  paused: (names, many) => `${names} ${many ? "are" : "is"} paused.`,
  failed: (names) => `${names} failed.`,
  "clear-plate": (names, many) => `${names} ${many ? "have plates" : "has a plate"} to clear.`,
  offline: (names, many) => `${names} ${many ? "are" : "is"} offline.`,
};

export function listNames(names: readonly string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function summarise(printers: readonly Printer[], now: number, zone?: string): string {
  if (printers.length === 0) return "No printers are set up yet.";
  return [needs(printers), nextFree(printers, now, zone)].filter(Boolean).join(" ");
}

function needs(printers: readonly Printer[]): string {
  const byKind = new Map<Attention["kind"], string[]>();
  let count = 0;
  for (const printer of inOrderOfNeed(printers)) {
    const attention = attentionFor(printer);
    if (!attention) continue;
    count += 1;
    byKind.set(attention.kind, [...(byKind.get(attention.kind) ?? []), printer.name]);
  }
  if (count > NAMED) return `${count} printers need you, ${[...byKind.values()][0]?.[0]} first.`;
  if (count > 0) {
    return [...byKind].map(([kind, names]) => CLAUSE[kind](listNames(names), names.length > 1)).join(" ");
  }
  return printers.some((printer) => printer.report) ? "Nothing needs you." : "Waiting for the first report.";
}

function nextFree(printers: readonly Printer[], now: number, zone?: string): string {
  const running = printers.filter((printer) => !attentionFor(printer));
  const free = running.filter((printer) => availabilityOf(printer).kind === "now");
  if (free.length > NAMED) return `${free.length} printers are free now.`;
  if (free.length > 0) {
    return `${listNames(free.map((printer) => printer.name))} ${free.length > 1 ? "are" : "is"} free now.`;
  }
  const times = running.flatMap((printer) => {
    const when = availabilityOf(printer);
    return when.kind === "at" ? [when.at] : [];
  });
  if (times.length === 0) return "";
  const next = Math.min(...times);
  return next <= now ? "Next printer free any minute." : `Next printer free ${atTime(next, now, zone)}.`;
}
