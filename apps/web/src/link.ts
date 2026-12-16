import { FleetMessage, type Printer } from "@layeryard/core";

/**
 * What this page knows, and whether it is still being told.
 * `printers` is null until the first readable message. `since` is when the page stopped hearing.
 */
export type Link =
  | { kind: "connecting" }
  | { kind: "unreachable"; why: Why }
  | { kind: "live"; printers: Printer[] }
  | { kind: "lost"; printers: Printer[]; since: number; why: Why };

type Why = "closed" | "unreadable";

export type LinkEvent = { kind: "message"; data: unknown; at: number } | { kind: "closed"; at: number };

export function nextLink(link: Link, event: LinkEvent): Link {
  switch (event.kind) {
    case "message": {
      const printers = readFleet(event.data);
      if (printers) return { kind: "live", printers };
      return drop(link, event.at, "unreadable");
    }
    case "closed":
      return drop(link, event.at, "closed");
  }
}

function drop(link: Link, at: number, why: Why): Link {
  switch (link.kind) {
    case "live":
      return { kind: "lost", printers: link.printers, since: at, why };
    case "lost":
      return link.why === why ? link : { ...link, why };
    case "connecting":
    case "unreachable":
      return { kind: "unreachable", why };
  }
}

function readFleet(data: unknown): Printer[] | null {
  if (typeof data !== "string") return null;
  try {
    const parsed = FleetMessage.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data.printers : null;
  } catch {
    return null;
  }
}

/** The server sends something at least every 15 seconds, so this long without a word means it is gone. */
export const SILENCE = 40_000;

/** Quick at first for a server restart, then every ten seconds. */
export function retryDelay(attempt: number): number {
  return Math.min(10_000, 500 * 2 ** attempt);
}
