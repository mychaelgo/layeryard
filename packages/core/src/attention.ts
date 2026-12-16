import type { Printer } from "./printer.ts";

export type Attention =
  | { kind: "failed"; reason: string }
  | { kind: "paused"; reason: string | null }
  | { kind: "offline"; reason: string }
  | { kind: "clear-plate" };

/** What a person has to go and do, or null when the printer can be left alone. */
export function attentionFor(printer: Printer): Attention | null {
  if (printer.connection.kind === "offline") {
    return { kind: "offline", reason: printer.connection.reason };
  }
  const activity = printer.report?.activity;
  switch (activity?.kind) {
    case "failed":
      return { kind: "failed", reason: activity.reason };
    case "paused":
      return { kind: "paused", reason: activity.reason };
    case "finished":
      return { kind: "clear-plate" };
    case "idle":
    case "preparing":
    case "printing":
    case undefined:
      return null;
    default: {
      const _exhaustive: never = activity;
      return _exhaustive;
    }
  }
}
