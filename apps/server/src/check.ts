import type { CheckResponse, Printer, PrinterConfig } from "@layeryard/core";
import { type Fleet, modelName } from "./fleet.ts";
import { type Watches, addressOf } from "./watches.ts";

const failed = (reason: string): CheckResponse => ({ kind: "failed", reason });

const interrupted = failed("The check was stopped before the printer answered.");

/** Tries a printer's settings without saving them, one printer at a time. */
export class ConnectionCheck {
  readonly #watches: Watches;
  readonly #fleet: Fleet;
  readonly #limitMs: number;
  #current: { address: string | null; stop: AbortController } | null = null;

  constructor(args: { watches: Watches; fleet: Fleet; limitMs: number }) {
    this.#watches = args.watches;
    this.#fleet = args.fleet;
    this.#limitMs = args.limitMs;
  }

  /**
   * `watched` is the fleet's printer at the same address. A printer may accept only one connection, so the fleet then
   * answers. Returns null while another check runs.
   */
  run(config: PrinterConfig, watched: PrinterConfig | null, gone: AbortSignal): Promise<CheckResponse> | null {
    if (this.#current && !this.#current.stop.signal.aborted) return null;
    const current = { address: addressOf(config), stop: new AbortController() };
    this.#current = current;
    const signal = AbortSignal.any([gone, current.stop.signal, this.#watches.closing]);
    const answer = watched ? this.#askFleet(config, watched, signal) : this.#askPrinter(config, signal);
    return answer.finally(() => {
      if (this.#current === current) this.#current = null;
    });
  }

  /** Ends a check of this address, so that the fleet can connect to it. */
  letGoOf(address: string | null): void {
    if (this.#current && address !== null && this.#current.address === address) this.#current.stop.abort();
  }

  async #askPrinter(config: PrinterConfig, signal: AbortSignal): Promise<CheckResponse> {
    const { promise, resolve } = Promise.withResolvers<CheckResponse>();
    const watching = this.#watches.open(config, (event) => {
      if (event.kind === "report") resolve({ kind: "ok", report: event.report });
      else if (event.connection.kind === "offline") resolve(failed(event.connection.reason));
    });
    // At once, so that the fleet can see this connection is leaving and wait for it.
    signal.addEventListener("abort", watching.stop, { once: true });
    const answer = await this.#inTime(promise, signal);
    watching.stop();
    await watching.done;
    return answer;
  }

  async #askFleet(config: PrinterConfig, watched: PrinterConfig, signal: AbortSignal): Promise<CheckResponse> {
    const clash = clashWith(config, watched);
    if (clash) return failed(clash);

    const { promise, resolve } = Promise.withResolvers<CheckResponse>();
    const look = () => {
      const printer = this.#fleet.printer(watched.id);
      const answer = printer ? answerFrom(printer) : failed(`${watched.name} was removed during the check.`);
      if (answer) resolve(answer);
    };
    const stopListening = this.#fleet.onChange(look);
    look();
    const answer = await this.#inTime(promise, signal);
    stopListening();
    return answer;
  }

  async #inTime(answer: Promise<CheckResponse>, signal: AbortSignal): Promise<CheckResponse> {
    const { promise: cutShort, resolve } = Promise.withResolvers<CheckResponse>();
    const seconds = Math.round(this.#limitMs / 1000);
    const timer = setTimeout(
      () =>
        resolve(
          failed(
            `The printer sent no status within ${seconds} seconds. Check that it is on, that the address is right, and that it is on the same network as LayerYard.`,
          ),
        ),
      this.#limitMs,
    );
    const stop = () => resolve(interrupted);
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
    const first = await Promise.race([answer, cutShort]);
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    return first;
  }
}

/** Null until the running watch knows. An old report from a printer that is now offline does not count. */
function answerFrom({ connection, report }: Printer): CheckResponse | null {
  if (connection.kind === "offline") return failed(connection.reason);
  return report ? { kind: "ok", report } : null;
}

/** The running watch proves nothing about other settings, and they cannot be tried while it holds the printer. */
function clashWith(config: PrinterConfig, watched: PrinterConfig): string | null {
  if (config.driver !== watched.driver) {
    return `${watched.name} already uses this address, and it is set up as ${modelName(watched)}.`;
  }
  if (
    config.driver === "bambu-lan" &&
    watched.driver === "bambu-lan" &&
    (config.serial !== watched.serial || config.accessCode !== watched.accessCode)
  ) {
    return `${watched.name} already uses this address with a different serial number or access code. Change them on ${watched.name} instead.`;
  }
  return null;
}
