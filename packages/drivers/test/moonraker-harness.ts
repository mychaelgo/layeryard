// Used by the tests of all three network drivers.
import { type AddressInfo, type Socket, createServer } from "node:net";
import { type PrinterConfig, PrinterReport } from "@layeryard/core";
import type { DriverEvent, Watch } from "../src/driver.ts";
import type { Backoff } from "../src/shared/reconnect.ts";

export const fastBackoff: Backoff = {
  soon: { firstMs: 5, maxMs: 20 },
  later: { firstMs: 400, maxMs: 800 },
  steadyMs: 60_000,
};

export function startWatching<C extends PrinterConfig>(watch: Watch<C>, config: C) {
  const events: DriverEvent[] = [];
  const stop = new AbortController();
  const checks = new Set<() => void>();
  const done = watch({
    config,
    signal: stop.signal,
    emit: (event) => {
      events.push(event);
      for (const check of checks) check();
    },
  });

  const until = <T>(what: string, find: (events: DriverEvent[]) => T | undefined): Promise<T> =>
    new Promise((resolve, reject) => {
      const finish = (act: () => void) => {
        clearTimeout(timer);
        checks.delete(check);
        act();
      };
      const check = () => {
        const found = find(events);
        if (found !== undefined) finish(() => resolve(found));
      };
      const timer = setTimeout(
        () => finish(() => reject(new Error(`Never saw ${what}. Saw ${JSON.stringify(events)}`))),
        3_000,
      );
      checks.add(check);
      check();
    });

  return {
    events,
    stop: async () => {
      stop.abort();
      await done;
    },
    report: (what: string, matches: (report: PrinterReport) => boolean = () => true) =>
      until(what, (all) => {
        for (const event of all) {
          if (event.kind === "report" && matches(event.report)) return PrinterReport.parse(event.report);
        }
      }),
    offlineReason: () =>
      until("an offline event", (all) => {
        for (const { kind, ...event } of all) {
          if (kind === "connection" && "connection" in event && event.connection.kind === "offline") {
            return event.connection.reason;
          }
        }
      }),
    until,
  };
}

/** A port on this machine that nothing listens on. */
export async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (address === null || typeof address === "string") throw new Error("No port");
  return address.port;
}

/** Accepts connections and never says a word, as a wrong address on the network can. */
export async function silentServer(): Promise<{ port: number; close: () => Promise<void> }> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.resume();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    close: async () => {
      sockets.forEach((socket) => socket.destroy());
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/** Copies of `value`, each with one part swapped for something a printer should never send. */
export function* withOneOddPart<T>(value: T): Generator<{ path: string; value: T }> {
  for (const odd of [null, "", "odd", -1, 1e9, [], {}]) {
    for (const path of pathsIn(value)) {
      const copy = structuredClone(value);
      let parent = copy as Record<string, unknown>;
      for (const key of path.slice(0, -1)) parent = parent[key] as Record<string, unknown>;
      parent[path.at(-1) ?? ""] = odd;
      yield { path: `${path.join(".")} = ${JSON.stringify(odd)}`, value: copy };
    }
  }
}

function pathsIn(value: unknown): string[][] {
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, part]) => [[key], ...pathsIn(part).map((path) => [key, ...path])]);
}

/** Parses each odd copy and returns the ones that gave an invalid report. No report at all is fine. */
export function brokenByOddParts<T>(value: T, report: (odd: T) => PrinterReport | null): string[] {
  return [...withOneOddPart(value)].flatMap(({ path, value: odd }) => {
    try {
      const made = report(odd);
      return made === null || PrinterReport.safeParse(made).success ? [] : [`invalid report for ${path}`];
    } catch (error) {
      return [`${path} threw ${String(error).slice(0, 100)}`];
    }
  });
}
