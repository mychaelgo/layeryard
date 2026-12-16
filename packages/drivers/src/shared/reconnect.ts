// Used by all three network drivers.
import { isIPv6 } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import type { PrinterReport } from "@layeryard/core";
import type { DriverEvent } from "../driver.ts";

/** How one connection ended. `later` is for a printer that turned us away, where asking again quickly does harm. */
export type Ended = { reason: string; retry: "soon" | "later" };

/** Runs one connection. It resolves after its sockets and timers are closed. */
export type Session = (args: { signal: AbortSignal; online: () => void }) => Promise<Ended>;

export type Backoff = {
  soon: { firstMs: number; maxMs: number };
  later: { firstMs: number; maxMs: number };
  /** A connection has to last this long before the delays start again from the first one. */
  steadyMs: number;
};

export const defaultBackoff: Backoff = {
  soon: { firstMs: 1_000, maxMs: 30_000 },
  later: { firstMs: 20_000, maxMs: 300_000 },
  steadyMs: 60_000,
};

export async function keepConnected(args: {
  host: string;
  signal: AbortSignal;
  emit: (event: DriverEvent) => void;
  backoff: Backoff;
  session: Session;
}): Promise<void> {
  const { host, signal, emit, backoff, session } = args;
  let attempt = 0;
  let offlineSince: string | null = null;
  let offlineReason: string | null = null;
  let onlineAt: number | null = null;

  const online = () => {
    if (onlineAt !== null || signal.aborted) return;
    onlineAt = Date.now();
    offlineSince = null;
    offlineReason = null;
    emit({ kind: "connection", connection: { kind: "online" } });
  };
  const offline = (reason: string) => {
    if (reason === offlineReason) return;
    offlineSince ??= new Date().toISOString();
    offlineReason = reason;
    emit({ kind: "connection", connection: { kind: "offline", since: offlineSince, reason } });
  };

  if (!signal.aborted) emit({ kind: "connection", connection: { kind: "connecting" } });
  if (!isBareHost(host)) {
    offline("The host in the config must be only an address, such as 192.168.1.20, without http:// or a port.");
    while (!signal.aborted) await pause(backoff.later.maxMs, signal);
  }
  while (!signal.aborted) {
    onlineAt = null;
    const ended = await session({ signal, online });
    if (signal.aborted) return;
    if (onlineAt !== null && Date.now() - onlineAt >= backoff.steadyMs) attempt = 0;
    offline(ended.reason);
    await pause(delayMs(backoff[ended.retry], attempt), signal);
    attempt += 1;
  }
}

export const delayMs = (step: { firstMs: number; maxMs: number }, attempt: number): number =>
  Math.min(step.firstMs * 2 ** Math.min(attempt, 20), step.maxMs);

/** An IPv6 address needs brackets inside a web address. */
export const inUrl = (host: string): string => (isIPv6(host) ? `[${host}]` : host);

const isBareHost = (host: string): boolean => isIPv6(host) || /^[a-z0-9._-]+$/i.test(host);

async function pause(ms: number, signal: AbortSignal): Promise<void> {
  await sleep(ms, undefined, { signal }).catch(() => {});
}

/** For a printer that talks to LayerYard but leaves out something every report needs. */
export const incomplete = (missing: string[]): Ended => ({
  reason: `The printer is connected and the config is right, but it does not send ${missing.join(" or ")} in a way LayerYard can read. The driver needs a fix for this model or firmware.`,
  retry: "later",
});

export const unreadable: Ended = {
  reason: "LayerYard stumbled over a message from the printer. The config is right. The driver needs a fix.",
  retry: "later",
};

/** Passes on reports that differ from the last one, at most once per interval, and always the newest. */
export function reportEmitter(emit: (event: DriverEvent) => void, everyMs: number) {
  let sent = "";
  let waiting: PrinterReport | null = null;
  let timer: NodeJS.Timeout | null = null;

  const flush = () => {
    timer = null;
    const report = waiting;
    waiting = null;
    if (!report) return;
    const text = JSON.stringify(report);
    if (text === sent) return;
    sent = text;
    emit({ kind: "report", report });
    timer = setTimeout(flush, everyMs);
  };

  return {
    push(report: PrinterReport) {
      waiting = report;
      if (!timer) flush();
    },
    stop() {
      if (timer) clearTimeout(timer);
      timer = null;
      waiting = null;
    },
  };
}

/** Words for a failed connection. The raw error is never shown, because it can quote a web address or a topic. */
export function networkReason(error: unknown, target: { host: string; port: number; portHint: string }): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return `The address ${target.host} was not found. Check the host in the config for a typing mistake.`;
  }
  if (code === "ECONNREFUSED") {
    return `${target.host} is there but refused port ${target.port}. ${target.portHint}`;
  }
  return `No answer from ${target.host}. Check that the printer is on, that it is on the same network as LayerYard, and that its address has not changed.`;
}
