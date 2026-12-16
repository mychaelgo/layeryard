import { isDeepStrictEqual } from "node:util";
import type { ConfigFor, FleetMessage, Printer, PrinterConfig, PrinterId } from "@layeryard/core";
import type { DriverEvent } from "@layeryard/drivers";
import type { Watches, Watching } from "./watches.ts";

const simulatedModels: Record<ConfigFor<"simulated">["model"], string> = {
  x2d: "Bambu Lab X2D",
  u1: "Snapmaker U1",
  "kobra-x": "Anycubic Kobra X",
};

export const modelName = (config: PrinterConfig): string =>
  config.driver === "simulated" ? simulatedModels[config.model] : config.model;

type Member = { config: PrinterConfig; printer: Printer; watching: Watching };

/** The live state of every printer that should be watched. */
export class Fleet {
  readonly #watches: Watches;
  readonly #listeners = new Set<() => void>();
  #members = new Map<PrinterId, Member>();

  constructor(watches: Watches) {
    this.#watches = watches;
  }

  snapshot(): FleetMessage {
    return { kind: "fleet", printers: [...this.#members.values()].map((member) => member.printer) };
  }

  printer(id: PrinterId): Printer | null {
    return this.#members.get(id)?.printer ?? null;
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Watches exactly these printers, in this order. One whose connection settings are the same stays connected, under
   * its new name if that changed. Every other watch is stopped or started.
   */
  sync(configs: PrinterConfig[]): void {
    const staying = this.#members;
    const wanted = new Map(configs.map((config) => [config.id, config]));
    for (const [id, member] of staying) {
      const config = wanted.get(id);
      if (config && sameConnection(member.config, config)) continue;
      member.watching.stop();
      staying.delete(id);
    }
    this.#members = new Map(
      configs.map((config) => {
        const member = staying.get(config.id);
        if (!member) return [config.id, this.#start(config)];
        return [config.id, { ...member, config, printer: { ...member.printer, name: config.name } }];
      }),
    );
    this.#notify();
  }

  #start(config: PrinterConfig): Member {
    return {
      config,
      printer: {
        id: config.id,
        name: config.name,
        model: modelName(config),
        connection: { kind: "connecting" },
        report: null,
        reportedAt: null,
      },
      watching: this.#watches.open(config, (event) => this.#apply(config.id, event)),
    };
  }

  #apply(id: PrinterId, event: DriverEvent): void {
    const member = this.#members.get(id);
    if (!member) return;
    const { printer } = member;
    this.#members.set(id, {
      ...member,
      printer:
        event.kind === "connection"
          ? { ...printer, connection: event.connection }
          : { ...printer, report: event.report, reportedAt: new Date().toISOString() },
    });
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}

const sameConnection = (a: PrinterConfig, b: PrinterConfig): boolean =>
  isDeepStrictEqual({ ...a, name: null }, { ...b, name: null });
