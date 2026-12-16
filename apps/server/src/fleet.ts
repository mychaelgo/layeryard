import { AsyncLocalStorage } from "node:async_hooks";
import type { ConfigFor, FleetMessage, Printer, PrinterConfig, PrinterId } from "@layeryard/core";
import { type DriverEvent, watchPrinter } from "@layeryard/drivers";

const simulatedModels: Record<ConfigFor<"simulated">["model"], string> = {
  x2d: "Bambu Lab X2D",
  u1: "Snapmaker U1",
  "kobra-x": "Anycubic Kobra X",
};

type Crash = (error: unknown) => void;

const runningDriver = new AsyncLocalStorage<Crash | undefined>();

/** Hands an error thrown inside a driver's own callback to that driver. Returns false when no driver threw it. */
export function blameDriver(error: unknown): boolean {
  const crash = runningDriver.getStore();
  crash?.(error);
  return crash !== undefined;
}

export class Fleet {
  readonly #configs: PrinterConfig[];
  readonly #watch: typeof watchPrinter;
  readonly #printers: Map<PrinterId, Printer>;
  readonly #listeners = new Set<() => void>();

  constructor(configs: PrinterConfig[], watch = watchPrinter) {
    this.#configs = configs;
    this.#watch = watch;
    this.#printers = new Map(
      configs.map((config) => [
        config.id,
        {
          id: config.id,
          name: config.name,
          model: config.driver === "simulated" ? simulatedModels[config.model] : config.model,
          connection: { kind: "connecting" },
          report: null,
          reportedAt: null,
        },
      ]),
    );
  }

  snapshot(): FleetMessage {
    return { kind: "fleet", printers: [...this.#printers.values()] };
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Watches every printer until `signal` aborts. Resolves once every driver has stopped. */
  async run(signal: AbortSignal): Promise<void> {
    await Promise.all(this.#configs.map((config) => this.#runDriver(config, signal)));
  }

  async #runDriver(config: PrinterConfig, signal: AbortSignal): Promise<void> {
    const crashed = new AbortController();
    const driverSignal = AbortSignal.any([signal, crashed.signal]);
    const crash: Crash = (error) => {
      if (driverSignal.aborted) return;
      console.error(`The ${config.driver} driver for ${config.name} crashed.`, error instanceof Error ? error.stack : error);
      this.#apply(config.id, offline(`The ${config.driver} driver crashed. Restart LayerYard to try again`));
      crashed.abort();
    };
    const emit = (event: DriverEvent) => {
      // Leaves the driver's context, so an error in a listener is not blamed on the driver.
      if (!driverSignal.aborted) runningDriver.run(undefined, () => this.#apply(config.id, event));
    };
    try {
      await runningDriver.run(crash, async () => this.#watch({ config, signal: driverSignal, emit }));
    } catch (error) {
      crash(error);
    }
  }

  #apply(id: PrinterId, event: DriverEvent): void {
    const printer = this.#printers.get(id);
    if (!printer) return;
    this.#printers.set(
      id,
      event.kind === "connection"
        ? { ...printer, connection: event.connection }
        : { ...printer, report: event.report, reportedAt: new Date().toISOString() },
    );
    for (const listener of this.#listeners) listener();
  }
}

function offline(reason: string): DriverEvent {
  return { kind: "connection", connection: { kind: "offline", since: new Date().toISOString(), reason } };
}
