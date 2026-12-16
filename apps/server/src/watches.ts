import { AsyncLocalStorage } from "node:async_hooks";
import type { PrinterConfig } from "@layeryard/core";
import { type DriverEvent, watchPrinter } from "@layeryard/drivers";

/** How long to wait for a crashed driver to close what it opened. It may be too broken to ever say it has. */
const CRASHED_WITHIN_MS = 5_000;

type Crash = (error: unknown) => void;

const runningDriver = new AsyncLocalStorage<Crash | undefined>();

/** Hands an error thrown inside a driver's own callback to that driver. Returns false when no driver threw it. */
export function blameDriver(error: unknown): boolean {
  const crash = runningDriver.getStore();
  crash?.(error);
  return crash !== undefined;
}

export type Watching = {
  stop: () => void;
  /** Aborts when the watch is stopped, when its driver crashes, and when LayerYard closes. */
  signal: AbortSignal;
  /** Settles once the driver has closed everything it opened. It never rejects. */
  done: Promise<void>;
};

/** Null for a simulated printer. */
export const addressOf = (config: PrinterConfig): string | null =>
  config.driver === "simulated" ? null : config.host.toLowerCase();

/** Every running driver, whether it serves the fleet or a connection check. */
export class Watches {
  readonly #watch: typeof watchPrinter;
  readonly #running = new Set<{ address: string | null } & Watching>();
  readonly #closing = new AbortController();

  constructor(watch = watchPrinter) {
    this.#watch = watch;
  }

  /** Aborts when LayerYard closes. */
  get closing(): AbortSignal {
    return this.#closing.signal;
  }

  /**
   * Starts a driver. A printer may accept only one connection, so this first waits for every stopped driver that is
   * still letting go of the same address.
   */
  open(config: PrinterConfig, emit: (event: DriverEvent) => void): Watching {
    const address = addressOf(config);
    const leaving = [...this.#running].filter(
      (other) => address !== null && other.address === address && other.signal.aborted,
    );
    const stopped = new AbortController();
    const signal = AbortSignal.any([this.#closing.signal, stopped.signal]);
    const done = Promise.all(leaving.map((other) => other.done)).then(() =>
      signal.aborted ? undefined : this.#run(config, signal, () => stopped.abort(), emit),
    );
    const watching = { address, signal, done, stop: () => stopped.abort() };
    this.#running.add(watching);
    void done.then(() => this.#running.delete(watching));
    return watching;
  }

  /** Stops every driver, and settles once they have all let go. */
  async close(): Promise<void> {
    this.#closing.abort();
    await Promise.all([...this.#running].map((watching) => watching.done));
  }

  async #run(
    config: PrinterConfig,
    signal: AbortSignal,
    stop: () => void,
    emit: (event: DriverEvent) => void,
  ): Promise<void> {
    let giveUp = () => {};
    const abandoned = new Promise<void>((resolve) => {
      giveUp = () => setTimeout(resolve, CRASHED_WITHIN_MS).unref();
    });
    const pass = (event: DriverEvent) => {
      // Leaves the driver's context, so an error in a listener is not blamed on the driver.
      if (!signal.aborted) runningDriver.run(undefined, () => emit(event));
    };
    const crash: Crash = (error) => {
      if (signal.aborted) return;
      console.error(`The ${config.driver} driver for ${config.name} crashed.`, error instanceof Error ? error.stack : error);
      pass(offline(`The ${config.driver} driver crashed. Restart LayerYard to try again`));
      stop();
      giveUp();
    };
    const finished = runningDriver.run(crash, async () => this.#watch({ config, signal, emit: pass })).catch(crash);
    await Promise.race([finished, abandoned]);
  }
}

function offline(reason: string): DriverEvent {
  return { kind: "connection", connection: { kind: "offline", since: new Date().toISOString(), reason } };
}
