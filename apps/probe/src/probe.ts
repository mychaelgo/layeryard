import { setTimeout as sleep } from "node:timers/promises";
import type { Config, PrinterConfig, PrinterReport } from "@layeryard/core";
import type { watchPrinter } from "@layeryard/drivers";
import { formatReport } from "./format.ts";

export type ProbeOptions = {
  config: Config;
  /** Null probes every printer in turn. */
  printerId: string | null;
  watch: typeof watchPrinter;
  print: (line: string) => void;
  signal: AbortSignal;
  /** How long to wait for a first report. */
  limitMs: number;
  /** Firmware and spools can come in a separate message, so this is how long to wait for them after it. */
  settleMs: number;
};

/** True when every printer it looked at sent a report. */
export async function probe(options: ProbeOptions): Promise<boolean> {
  const { config, printerId, signal } = options;
  const print = withoutSecrets(config, options.print);
  const chosen = config.printers.filter((printer) => printerId === null || printer.id === printerId);
  if (chosen.length === 0) {
    const known = config.printers.map((printer) => printer.id).join(", ") || "none";
    print(printerId === null ? "The config lists no printers." : `No printer has that id. The config has: ${known}`);
    return false;
  }

  print("This only reads. It does not move, heat, start, stop or change anything on a printer.");
  let allReported = true;
  for (const printer of chosen) {
    if (signal.aborted) return false;
    print("");
    allReported = (await probeOne(printer, { ...options, print })) && allReported;
  }
  return allReported;
}

async function probeOne(printer: PrinterConfig, options: ProbeOptions): Promise<boolean> {
  const { watch, print, limitMs, settleMs } = options;
  const where = "host" in printer ? ` at ${printer.host}` : "";
  print(`${printer.name} (${printer.model}, ${printer.driver} driver${where})`);

  const stop = new AbortController();
  const signal = AbortSignal.any([stop.signal, options.signal]);
  const reported = Promise.withResolvers<void>();
  let latest: PrinterReport | null = null;

  const watching = watch({
    config: printer,
    signal,
    emit: (event) => {
      if (event.kind === "report") {
        latest = event.report;
        reported.resolve();
      } else if (event.connection.kind === "offline") {
        print(`  Connection Offline. ${event.connection.reason}`);
      } else {
        print(`  Connection ${event.connection.kind === "online" ? "Online" : "Connecting"}`);
      }
    },
  });

  await Promise.race([
    reported.promise.then(() => sleep(settleMs, undefined, { signal })),
    sleep(limitMs, undefined, { signal }),
  ]).catch(() => {});
  stop.abort();
  await watching;

  if (!latest) {
    print(`  No report${options.signal.aborted ? "" : ` within ${Math.round(limitMs / 1000)} seconds`}.`);
    return false;
  }
  for (const line of formatReport(latest)) print(`  ${line}`);
  return true;
}

/** The drivers keep these out of what they say. This is a second lock, because people paste probe output into chats. */
function withoutSecrets(config: Config, print: (line: string) => void): (line: string) => void {
  const secrets = config.printers.flatMap((printer) => {
    if (printer.driver === "bambu-lan") return [printer.serial, printer.accessCode];
    if (printer.driver === "moonraker") return printer.apiKey ? [printer.apiKey] : [];
    return [];
  });
  return (line) => print(secrets.reduce((text, secret) => text.replaceAll(secret, "[hidden]"), line));
}
