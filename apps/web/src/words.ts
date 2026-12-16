import { type Attention, type Job, type Printer, type PrinterReport, type Temperature, attentionFor } from "@layeryard/core";
import { availabilityOf } from "./order.ts";
import { ago, atTime, duration } from "./time.ts";

export type Need = {
  label: string;
  /** Red is for something that broke. Everything else a person does is tape blue. */
  tone: "tape" | "stop";
  what: string;
  action: string;
};

export type BayWords = {
  need: Need | null;
  job: string | null;
  detail: string;
  time: { main: string; sub: string | null } | null;
};

export function wordsFor(printer: Printer, now: number, zone?: string): BayWords {
  const attention = attentionFor(printer);
  return {
    need: attention && needWords(attention, printer.report !== null),
    job: jobOf(printer.report)?.name ?? null,
    detail: detailOf(printer, now),
    time: timeOf(printer, now, zone),
  };
}

function needWords(attention: Attention, hasReported: boolean): Need {
  switch (attention.kind) {
    case "paused":
      return attention.reason === null
        ? {
            label: "Paused",
            tone: "tape",
            what: "The printer did not say why.",
            action: "Read the message on its screen, then resume the job there.",
          }
        : {
            label: "Paused",
            tone: "tape",
            what: asSentence(attention.reason),
            action: "Fix it at the printer, then resume the job on its screen.",
          };
    case "failed":
      return {
        label: "Failed",
        tone: "stop",
        what: asSentence(attention.reason),
        action: "Read the message on its screen, then clear the plate before the next job.",
      };
    case "clear-plate":
      return {
        label: "Plate full",
        tone: "tape",
        what: "Take the print off the plate.",
        action: "The printer can take another job once the plate is clear.",
      };
    case "offline":
      return {
        label: "Offline",
        tone: "stop",
        what: asSentence(attention.reason),
        action: hasReported
          ? "Check that it is switched on and connected to your network."
          : "Check that it is switched on and that its details in layeryard.config.json are right.",
      };
  }
}

function jobOf(report: PrinterReport | null): Job | null {
  return report && report.activity.kind !== "idle" ? report.activity.job : null;
}

function detailOf(printer: Printer, now: number): string {
  const { connection, report, reportedAt } = printer;
  if (!report) {
    return {
      connecting: "Connecting",
      online: "Connected, waiting for its first report",
      offline: "It has not reported since the server started",
    }[connection.kind];
  }
  const doing = activityText(report);
  if (connection.kind === "online" || reportedAt === null) return doing;
  const seen = `last report ${ago(Date.parse(reportedAt), now)}`;
  return `${doing}, ${connection.kind === "connecting" ? `reconnecting, ${seen}` : seen}`;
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
    heat && toGo(heat) >= 2 ? [`${what} ${Math.round(heat.current)} of ${Math.round(heat.target)}\u00a0°C`] : [],
  );
  return ["Getting ready", ...waits].join(", ");
}

function timeOf(printer: Printer, now: number, zone?: string): BayWords["time"] {
  const { connection, report } = printer;
  const activity = report?.activity;
  if (!activity) return null;
  if (activity.kind === "paused" && connection.kind === "online") {
    const left = activity.job.remainingSeconds;
    return left === null ? null : { main: `${duration(left * 1000)} left`, sub: "once it resumes" };
  }
  const free = availabilityOf(printer);
  if (free.kind === "now") return { main: "Free now", sub: null };
  if (free.kind === "unknown") {
    return (activity.kind === "printing" || activity.kind === "preparing") && connection.kind !== "offline"
      ? { main: "Finish not known", sub: "The printer gives no time" }
      : null;
  }
  if (connection.kind === "offline") {
    return { main: `${free.at < now ? "Was due" : "Due"} ${atTime(free.at, now, zone)}`, sub: "if it kept printing" };
  }
  if (free.at <= now) return { main: "Free any minute", sub: null };
  return { main: `Free ${atTime(free.at, now, zone)}`, sub: `${duration(free.at - now)} left` };
}

/** Reasons come from drivers, so they may lack a capital or a full stop. */
function asSentence(text: string): string {
  const trimmed = text.trim();
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}${/[.!?]$/.test(trimmed) ? "" : "."}`;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}
