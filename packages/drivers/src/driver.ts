import type { Connection, PrinterConfig, PrinterReport } from "@layeryard/core";

export type DriverEvent =
  | { kind: "connection"; connection: Connection }
  | { kind: "report"; report: PrinterReport };

/**
 * Watches one printer until `signal` aborts. It only reads.
 * It reconnects by itself and reports failures as offline events, so it never rejects for a network fault.
 * It resolves once every socket and timer it opened is closed.
 */
export type Watch<C extends PrinterConfig> = (args: {
  config: C;
  signal: AbortSignal;
  emit: (event: DriverEvent) => void;
}) => Promise<void>;
