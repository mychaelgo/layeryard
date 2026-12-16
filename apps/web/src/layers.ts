import type { Job, Printer, PrinterReport } from "@layeryard/core";

/** The most layers the drawing holds. Beyond this, one drawn layer stands for several real ones. */
const MOST = 26;

export function progressOf(job: Job): number {
  const done = job.layer ? job.layer.current / job.layer.total : job.progressPct / 100;
  return Math.min(1, Math.max(0, done));
}

/** The colours in the job, in slot order. Empty when the printer does not say. */
export function jobColors(report: PrinterReport, job: Job): string[] {
  const slots = report.feeders.flatMap((feeder) => feeder.slots);
  const only = report.tools.length === 1 ? report.tools[0]?.loadedSlot : null;
  const used = job.usesSlots.length > 0 ? job.usesSlots : only ? [only] : [];
  const colors = used.flatMap((id) => slots.find((slot) => slot.id === id)?.filament?.colors ?? []);
  return [...new Set(colors)];
}

/** What the drawing can honestly show for a printer. */
export type Picture =
  /** Never reported, so even an empty plate would be a claim. */
  | { kind: "unknown" }
  | { kind: "empty-plate" }
  | {
      kind: "part";
      progress: number;
      /** Drawn layers so far, out of `total`. */
      laid: number;
      total: number;
      colors: string[];
      state: "growing" | "done" | "stopped" | "last-known";
    };

const STATE = {
  preparing: "growing",
  printing: "growing",
  paused: "growing",
  finished: "done",
  failed: "stopped",
} as const;

export function pictureOf({ report, connection }: Printer): Picture {
  if (!report) return { kind: "unknown" };
  const { activity } = report;
  if (activity.kind === "idle" || activity.job === null) return { kind: "empty-plate" };
  const progress = activity.kind === "finished" ? 1 : progressOf(activity.job);
  const total = Math.min(MOST, activity.job.layer?.total ?? MOST);
  return {
    kind: "part",
    progress,
    laid: laidOf(progress, total),
    total,
    colors: jobColors(report, activity.job),
    state: connection.kind === "offline" ? "last-known" : STATE[activity.kind],
  };
}

/** A started job always shows a layer, and only a complete one shows them all. */
function laidOf(progress: number, total: number): number {
  if (progress === 0 || progress === 1) return progress * total;
  return Math.min(Math.max(1, Math.floor(progress * total)), Math.max(1, total - 1));
}

/** Which colour a layer takes. Colours come round twice when there is room, so each shows early in the job. */
export function colorIndexAt(layer: number, total: number, colors: number): number {
  const bands = colors * 2 <= total && colors > 1 ? colors * 2 : colors;
  return Math.floor((layer / total) * bands) % colors;
}

export function describePicture(picture: Picture): string {
  switch (picture.kind) {
    case "unknown":
      return "Nothing reported yet";
    case "empty-plate":
      return "Nothing on the plate";
    case "part": {
      const built = `${Math.floor(picture.progress * 100)}% printed`;
      return picture.state === "last-known" ? `${built} at the last report` : built;
    }
  }
}
