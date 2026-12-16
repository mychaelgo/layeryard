import type { Job, Printer, PrinterReport } from "@layeryard/core";

/** How far a job has got. `layers` is null when the printer does not count them. */
export type Progress = { done: number; layers: number | null };

export function progressOf(job: Job): Progress {
  const done = job.layer ? job.layer.current / job.layer.total : job.progressPct / 100;
  return { done: Math.min(1, Math.max(0, done)), layers: job.layer?.total ?? null };
}

/** The colours in the job, in slot order. Empty when the printer does not say. */
export function jobColors(report: PrinterReport, job: Job): string[] {
  const slots = report.feeders.flatMap((feeder) => feeder.slots);
  const only = report.tools.length === 1 ? report.tools[0]?.loadedSlot : null;
  const used = job.usesSlots.length > 0 ? job.usesSlots : only ? [only] : [];
  const colors = used.flatMap((id) => slots.find((slot) => slot.id === id)?.filament?.colors ?? []);
  return [...new Set(colors)];
}

export type Course = { x: number; y: number; width: number; height: number };

export type Stack = {
  /** Laid courses from the plate up. The last one may be part way across. */
  laid: Course[];
  /** The full height the job will reach, around every course. */
  envelope: Course;
  sheet: Course;
  bed: Course;
  /** Where the nozzle tip touches, or null when the stack is complete. */
  tip: { x: number; y: number } | null;
  nozzle: { width: number; height: number };
};

/** Tall enough to show a groove between courses, and whole so the grooves stay sharp. */
function courseHeight(size: number): number {
  if (size < 56) return 3;
  if (size < 88) return 4;
  if (size < 112) return 5;
  return size < 176 ? 6 : 8;
}

/**
 * Lays out the side view on whole pixels. Every job gets the same plain block, because the data holds no shape.
 * One drawn course stands for one or more real layers, never for part of one.
 */
export function stackOf({ done, layers }: Progress, size: number): Stack {
  const pitch = courseHeight(size);
  const inset = Math.round(size / 10);
  const sheetHeight = Math.max(2, Math.round(size / 40));
  const bedHeight = Math.round(size / 16);
  const nozzle = { width: inset * 2, height: Math.round(size / 5) };
  const plateTop = size - sheetHeight - bedHeight;
  const room = Math.floor((plateTop - nozzle.height) / pitch);
  const count = Math.max(1, Math.min(room, layers ?? room));
  const width = Math.round((size * 0.62) / 2) * 2;
  const left = (size - width) / 2;

  const filled = done * count;
  const whole = Math.floor(filled + 1e-9);
  const part = Math.max(0, filled - whole);

  const courseAt = (index: number, portion: number): Course => {
    // Alternate courses sit in by a hair, as the sides of a real print do.
    const jog = index % 2 === 0 ? 0 : Math.max(1, Math.round(pitch / 6));
    const full = width - 2 * jog;
    const length = portion === 1 ? full : Math.max(pitch, Math.round(portion * full));
    return {
      // Every second course runs back the other way, as a printer lays them.
      x: index % 2 === 0 ? left + jog : left + jog + full - length,
      y: plateTop - (index + 1) * pitch,
      width: length,
      height: pitch,
    };
  };

  const laid = Array.from({ length: whole }, (_, index) => courseAt(index, 1));
  let tip: Stack["tip"] = null;
  if (whole < count) {
    const forward = whole % 2 === 0;
    if (part > 0) {
      const current = courseAt(whole, part);
      laid.push(current);
      tip = { x: forward ? current.x + current.width : current.x, y: current.y };
    } else {
      tip = { x: forward ? left : left + width, y: plateTop - (whole + 1) * pitch };
    }
  }
  return {
    laid,
    envelope: { x: left, y: plateTop - count * pitch, width, height: count * pitch },
    sheet: { x: 0, y: plateTop, width: size, height: sheetHeight },
    bed: { x: inset, y: plateTop + sheetHeight, width: size - 2 * inset, height: bedHeight },
    tip,
    nozzle,
  };
}

export type Segment<Paint> = { x: number; width: number; paint: Paint };

/**
 * Splits one course between the colours in the job. A multicolour print carries every colour up the part,
 * so the seams run up the stack, stepping a little from one course to the next.
 */
export function segmentsOf<Paint>(
  index: number,
  paints: readonly Paint[],
  envelope: Course,
  pitch: number,
): Segment<Paint>[] {
  const sway = [0, 1, 2, 1];
  const seam = (nth: number): number => {
    if (nth === 0) return envelope.x;
    if (nth === paints.length) return envelope.x + envelope.width;
    const step = (sway[(index + nth) % sway.length] ?? 0) - 1;
    return Math.round(envelope.x + (envelope.width * nth) / paints.length + (step * pitch) / 2);
  };
  return paints.map((paint, nth) => ({ x: seam(nth), width: seam(nth + 1) - seam(nth), paint }));
}

/** What the drawing can honestly show for a printer. */
export type Picture =
  /** Never reported, so even an empty plate would be a claim. */
  | { kind: "unknown" }
  | { kind: "bare-plate" }
  | {
      kind: "stack";
      progress: Progress;
      colors: string[];
      state: "printing" | "parked" | "done" | "stopped" | "last-known";
    };

export function pictureOf(printer: Printer): Picture {
  const { report } = printer;
  if (!report) return { kind: "unknown" };
  const { activity } = report;
  if (activity.kind === "idle" || activity.job === null) return { kind: "bare-plate" };
  const state = {
    preparing: "parked",
    printing: "printing",
    paused: "parked",
    finished: "done",
    failed: "stopped",
  } as const;
  return {
    kind: "stack",
    progress: activity.kind === "finished" ? { ...progressOf(activity.job), done: 1 } : progressOf(activity.job),
    colors: jobColors(report, activity.job),
    state: printer.connection.kind === "offline" ? "last-known" : state[activity.kind],
  };
}

export function describePicture(picture: Picture): string {
  switch (picture.kind) {
    case "unknown":
      return "No drawing, because this printer has not reported yet.";
    case "bare-plate":
      return "An empty plate.";
    case "stack": {
      const built = `A plain block, ${Math.floor(picture.progress.done * 100)}% built. It shows progress, not the shape of the part.`;
      return picture.state === "last-known" ? `Last known state. ${built}` : built;
    }
  }
}
