import { type Job, type Printer, type PrinterReport, type Temperature, attentionFor } from "@layeryard/core";
import { availabilityOf } from "./order.ts";
import { ago, atTime, duration } from "./time.ts";

export type PanelWords = {
  status: string;
  /** When the printer is free, or how long a paused job still needs. */
  time: string | null;
  job: string | null;
  detail: string;
  /** How long a running job still needs. */
  left: string | null;
  /** What is wrong and what to do at the machine. Null when the printer can be left alone. */
  need: { what: string; action: string | null } | null;
};

export function wordsFor(printer: Printer, now: number, zone?: string): PanelWords {
  return {
    status: statusOf(printer),
    ...timeOf(printer, now, zone),
    job: jobOf(printer.report)?.name ?? null,
    detail: detailOf(printer, now),
    need: needOf(printer),
  };
}

function statusOf({ connection, report }: Printer): string {
  if (connection.kind === "offline") return "Offline";
  if (connection.kind === "connecting") return report ? "Reconnecting" : "Connecting";
  if (!report) return "Connected";
  return {
    idle: "Idle",
    preparing: "Getting ready",
    printing: "Printing",
    paused: "Paused",
    finished: "Finished",
    failed: "Failed",
  }[report.activity.kind];
}

/** Reasons are written by the drivers. They all say "ran out" for this one, and nothing else does. */
export function needsFilament(reason: string | null): boolean {
  return reason !== null && /\bran out\b/i.test(reason) && /filament/i.test(reason);
}

function needOf(printer: Printer): PanelWords["need"] {
  const attention = attentionFor(printer);
  switch (attention?.kind) {
    case undefined:
      return null;
    case "paused":
      if (attention.reason === null) {
        return {
          what: "The printer did not say why it paused.",
          action: "Read the message on its screen, then resume the job there.",
        };
      }
      return {
        what: asSentence(attention.reason),
        action: needsFilament(attention.reason)
          ? "Load more, then resume the job on the printer's screen."
          : "Check the printer, then resume the job on its screen.",
      };
    case "failed":
      return {
        what: asSentence(attention.reason),
        action: "Read the printer's screen, then clear the plate before the next job.",
      };
    case "clear-plate":
      return { what: "Take the print off the plate.", action: "The printer can take another job after that." };
    case "offline": {
      const what = asSentence(attention.reason);
      // Some reasons already say what to do, and that advice is better than this.
      if (/[.!?]\s+\S/.test(what)) return { what, action: null };
      return {
        what,
        action: printer.report
          ? "Check that it is switched on and connected to your network."
          : "Check its details on the Printers page, and that it is switched on.",
      };
    }
  }
}

function jobOf(report: PrinterReport | null): Job | null {
  return report && report.activity.kind !== "idle" ? report.activity.job : null;
}

function detailOf({ connection, report, reportedAt }: Printer, now: number): string {
  if (!report) {
    return {
      connecting: "Waiting for the printer to answer",
      online: "Waiting for its first report",
      offline: "It has not reported since the server started",
    }[connection.kind];
  }
  const doing = activityText(report);
  if (connection.kind === "online" || reportedAt === null) return doing;
  return `${doing}, last report ${ago(Date.parse(reportedAt), now)}`;
}

function activityText(report: PrinterReport): string {
  const { activity } = report;
  switch (activity.kind) {
    case "idle":
      return "Nothing printing";
    case "preparing":
      return heatingText(report);
    case "printing":
    case "paused":
      return progressText(activity.job);
    case "finished":
      return activity.job.layer ? `All ${activity.job.layer.total} layers printed` : "Finished";
    case "failed":
      return activity.job ? `Stopped at ${lowerFirst(progressText(activity.job))}` : "No job was reported";
  }
}

/** What a printer answered when its connection was checked. */
export function answerText(report: PrinterReport): string {
  const { activity } = report;
  if (activity.kind === "idle") return "Nothing is printing.";
  if (activity.job === null) return asSentence(activity.kind === "failed" ? activity.reason : activityText(report));
  return `${activity.job.name}. ${activityText(report)}.`;
}

export function progressText(job: Job): string {
  return job.layer ? `Layer ${job.layer.current} of ${job.layer.total}` : `${Math.floor(job.progressPct)}% printed`;
}

/** Says only what it is still waiting for: the bed, and the nozzle with furthest to go. */
function heatingText({ bed, tools }: PrinterReport): string {
  const toGo = ({ current, target }: Temperature) => target - current;
  const nozzle = tools.map((tool) => tool.temperature).sort((a, b) => toGo(b) - toGo(a))[0];
  const waits = [
    { what: "bed", heat: bed },
    { what: "nozzle", heat: nozzle },
  ].flatMap(({ what, heat }) =>
    heat && toGo(heat) >= 2 ? [`${what} ${Math.round(heat.current)} of ${Math.round(heat.target)} °C`] : [],
  );
  return waits.length > 0 ? `Heating, ${waits.join(", ")}` : "Getting ready";
}

function timeOf(printer: Printer, now: number, zone?: string): Pick<PanelWords, "time" | "left"> {
  const { connection, report } = printer;
  const activity = report?.activity;
  const nothing = { time: null, left: null };
  if (!activity) return nothing;
  if (activity.kind === "paused" && connection.kind === "online") {
    const left = activity.job.remainingSeconds;
    return left === null ? nothing : { time: `${duration(left * 1000)} left`, left: null };
  }
  const free = availabilityOf(printer);
  if (free.kind === "now") return { time: "Free now", left: null };
  if (free.kind === "unknown") {
    const running = activity.kind === "printing" || activity.kind === "preparing";
    return running && connection.kind !== "offline" ? { time: "Finish not known", left: null } : nothing;
  }
  if (connection.kind === "offline") {
    return { time: `${free.at < now ? "Was due" : "Due"} ${atTime(free.at, now, zone)}`, left: null };
  }
  if (free.at <= now) return { time: "Free any minute", left: null };
  return { time: `Free ${atTime(free.at, now, zone)}`, left: connection.kind === "online" ? `${duration(free.at - now)} left` : null };
}

/** Reasons come from drivers, so they may lack a capital or a full stop. */
export function asSentence(text: string): string {
  const trimmed = text.trim();
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}${/[.!?]$/.test(trimmed) ? "" : "."}`;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}
