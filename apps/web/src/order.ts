import { type Attention, type Printer, attentionFor } from "@layeryard/core";
import { finishesAt } from "./time.ts";

/**
 * A paused job is losing time and bed heat, so it comes first.
 * Offline comes last because a printer is often just switched off.
 */
const NEED_ORDER: Record<Attention["kind"], number> = {
  paused: 0,
  failed: 1,
  "clear-plate": 2,
  offline: 3,
};
const NO_NEED = 4;

/** When a printer can take a job: now, at a known time, or not known. */
export type Availability = { kind: "now" } | { kind: "at"; at: number } | { kind: "unknown" };

export function availabilityOf(printer: Printer): Availability {
  if (printer.connection.kind === "online" && printer.report?.activity.kind === "idle") {
    return { kind: "now" };
  }
  const at = finishesAt(printer);
  return at === null ? { kind: "unknown" } : { kind: "at", at };
}

function sortKey(printer: Printer): [need: number, free: number, hasReport: number] {
  const attention = attentionFor(printer);
  if (attention) return [NEED_ORDER[attention.kind], 0, 0];
  const free = availabilityOf(printer);
  const reported = printer.report ? 0 : 1;
  switch (free.kind) {
    case "now":
      return [NO_NEED, 0, reported];
    case "at":
      return [NO_NEED, free.at, reported];
    case "unknown":
      return [NO_NEED, Number.MAX_SAFE_INTEGER, reported];
  }
}

/** Printers that need a person first, then by when they are free. The id settles ties so panels hold still. */
export function inOrderOfNeed(printers: readonly Printer[]): Printer[] {
  return printers
    .map((printer) => ({ printer, key: sortKey(printer) }))
    .sort(
      (a, b) =>
        a.key[0] - b.key[0] ||
        a.key[1] - b.key[1] ||
        a.key[2] - b.key[2] ||
        (a.printer.id < b.printer.id ? -1 : 1),
    )
    .map(({ printer }) => printer);
}
