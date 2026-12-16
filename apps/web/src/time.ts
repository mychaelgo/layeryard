import type { Job, Printer } from "@layeryard/core";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** The job a printer is working through, or null when nothing is moving towards a finish. */
function runningJob(printer: Printer): Job | null {
  const activity = printer.report?.activity;
  return activity?.kind === "printing" || activity?.kind === "preparing" ? activity.job : null;
}

/**
 * Counted from the report, not from now, so a finish time stays put while the connection is down.
 * Null when the printer is not running a job or does not say how long is left.
 */
export function finishesAt(printer: Printer): number | null {
  const left = runningJob(printer)?.remainingSeconds ?? null;
  if (left === null || printer.reportedAt === null) return null;
  return Date.parse(printer.reportedAt) + left * 1000;
}

/** Keeps "at 14:20" and "12 min" from breaking across lines. */
const JOIN = "\u00a0";
const AT = `at${JOIN}`;

/** "at 14:20", "tomorrow at 02:20", "on Friday at 02:20" or "on 24 December at 02:20". */
export function atTime(at: number, now: number, zone?: string): string {
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: zone,
  }).format(at);
  const days = dayNumber(at, zone) - dayNumber(now, zone);
  if (days === 0) return `${AT}${time}`;
  if (days === 1) return `tomorrow ${AT}${time}`;
  if (days === -1) return `yesterday ${AT}${time}`;
  const date = new Intl.DateTimeFormat(
    "en-GB",
    days > 1 && days < 7
      ? { weekday: "long", timeZone: zone }
      : { day: "numeric", month: "long", timeZone: zone },
  ).format(at);
  return `on ${date} ${AT}${time}`;
}

function dayNumber(at: number, zone?: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(at);
  return Date.parse(`${parts}T00:00:00Z`) / DAY;
}

/** "1 h 12 min", "12 min" or "less than a minute". */
export function duration(ms: number): string {
  const minutes = Math.round(ms / MINUTE);
  if (ms < MINUTE) return "less than a minute";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}${JOIN}min`;
  return rest === 0 ? `${hours}${JOIN}h` : `${hours}${JOIN}h ${rest}${JOIN}min`;
}

/** "4 min ago". Days once the hours stop being useful. */
export function ago(since: number, now: number): string {
  const ms = Math.max(0, now - since);
  const days = Math.floor(ms / DAY);
  if (days >= 2) return `${days} days ago`;
  return `${duration(ms)} ago`;
}
