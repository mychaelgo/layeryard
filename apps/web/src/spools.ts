import type { Feeder, Filament, PrinterReport, Slot } from "@layeryard/core";
import { listNames } from "./summary.ts";

export type Spool = {
  id: string;
  label: string;
  filament: Filament | null;
  /** The running job uses this one and leaves others alone. Marking every spool would point at none. */
  marked: boolean;
  /** Everything about the spool for a screen reader, which cannot see the colour, the ring or the place in the row. */
  sentence: string;
};

/** The spools that share a line, with what they sit in. */
export type SpoolGroup = { id: string; label: string; loaded: string | null; spools: Spool[] };

export function spoolGroups(report: PrinterReport): SpoolGroup[] {
  const { activity } = report;
  const job = activity.kind === "preparing" || activity.kind === "printing" || activity.kind === "paused" ? activity.job : null;
  const uses = new Set(job?.usesSlots);
  const loaded = job ? loadedSlots(report) : new Set<Slot["id"]>();
  const usesAll = filledSlots(report).every(({ id }) => uses.has(id));

  return linesOf(report.feeders).map(({ label, places }) => {
    const spools = places.map(({ feeder, slot, label }): Spool & { loaded: boolean } => {
      const used = uses.has(slot.id);
      const isLoaded = loaded.has(slot.id);
      const unit = feeder.slots.length === 1 ? feeder.label : `${feeder.label}, ${slotName(slot.label)}`;
      const facts = [unit, filamentText(slot.filament), used && "used by this job", isLoaded && "loaded now"];
      return {
        id: `${feeder.id} ${slot.id}`,
        label,
        filament: slot.filament,
        marked: used && !usesAll,
        sentence: facts.filter(Boolean).join(", "),
        loaded: isLoaded,
      };
    });
    const names = spools.filter((spool) => spool.loaded).map((spool) => slotName(spool.label));
    return {
      id: spools[0]?.id ?? label,
      label,
      loaded: names.length > 0 ? `${sentenceCase(listNames(names))} loaded` : null,
      spools,
    };
  });
}

/** The figure beside a spool. None when the printer cannot measure it. */
export function amountText(filament: Filament | null): string | null {
  if (!filament) return "Empty";
  return filament.remainingPct === null ? null : `${Math.round(filament.remainingPct)}%`;
}

type Place = { feeder: Feeder; slot: Slot; label: string };
type Line = { label: string; places: Place[] };

/** A line for each feeder, except that spool holders for one spool each share theirs. */
function linesOf(feeders: Feeder[]): Line[] {
  const runs: Feeder[][] = [];
  for (const feeder of feeders) {
    const run = runs.at(-1);
    if (run && holdsOne(feeder) && run.every(holdsOne)) run.push(feeder);
    else runs.push([feeder]);
  }
  return runs.flatMap((run) => sharedLine(run) ?? run.map(ownLine));
}

const holdsOne = ({ kind, slots }: Feeder) => kind === "spool-holder" && slots.length === 1;

const ownLine = (feeder: Feeder): Line => ({
  label: feeder.label,
  places: feeder.slots.map((slot) => ({ feeder, slot, label: slot.label })),
});

/**
 * "Left external spool" and "Right external spool" become "External spools" with Left and Right.
 * Null when the names have nothing in common, because a shared label would then be made up.
 */
function sharedLine(feeders: Feeder[]): Line | null {
  if (feeders.length < 2) return null;
  const names = feeders.map(({ label }) => label.split(" "));
  const start = sharedWords(names);
  const end = sharedWords(names.map((words) => words.slice(start.length).reverse())).reverse();
  const shared = [...start, ...end].join(" ");
  if (!shared) return null;

  const places = feeders.flatMap((feeder) => feeder.slots.map((slot) => ({ feeder, slot, label: slot.label })));
  const distinct = new Set(places.map(({ label }) => label)).size === places.length;
  return {
    label: `${sentenceCase(shared)}s`,
    places: distinct
      ? places
      : places.map((place, index) => {
          const words = names[index] ?? [];
          return { ...place, label: words.slice(start.length, words.length - end.length).join(" ") };
        }),
  };
}

function sharedWords([first = [], ...others]: string[][]): string[] {
  const end = first.findIndex((word, index) => others.some((words) => words[index] !== word));
  return end < 0 ? first : first.slice(0, end);
}

/** Empty when every spool is loaded, as on a printer with a nozzle for each, because that singles out none. */
function loadedSlots(report: PrinterReport): Set<Slot["id"]> {
  const loaded = new Set(report.tools.flatMap(({ loadedSlot }) => loadedSlot ?? []));
  return filledSlots(report).every(({ id }) => loaded.has(id)) ? new Set() : loaded;
}

const filledSlots = ({ feeders }: PrinterReport) => feeders.flatMap(({ slots }) => slots).filter(({ filament }) => filament);

const slotName = (label: string) => (/^\d+$/.test(label) ? `slot ${label}` : label);

const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function filamentText(filament: Filament | null): string {
  if (!filament) return "empty";
  const left = filament.remainingPct === null ? "amount not known" : `${Math.round(filament.remainingPct)}% left`;
  return `${filament.name ?? filament.material}, ${left}`;
}
