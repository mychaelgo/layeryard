import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { type Connection, PrinterConfig } from "@layeryard/core";
import type { DriverEvent, watchPrinter } from "@layeryard/drivers";
import { afterEach, expect, test, vi } from "vitest";
import { Fleet } from "../src/fleet.ts";
import { Watches } from "../src/watches.ts";

const configs = ["a", "b"].map((id) => PrinterConfig.parse({ id, name: id, driver: "simulated", model: "u1" }));

const report = {
  activity: { kind: "idle" },
  tools: [],
  feeders: [],
  bed: { current: 25, target: 0 },
  chamber: null,
  firmware: null,
} satisfies Extract<DriverEvent, { kind: "report" }>["report"];

const untilAborted = (signal: AbortSignal) =>
  new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));

afterEach(() => void vi.restoreAllMocks());

test("the last report survives the printer going offline", async () => {
  const lost: Connection = { kind: "offline", since: "2026-12-16T08:00:00Z", reason: "No answer" };
  const watches = new Watches(async ({ signal, emit }) => {
    emit({ kind: "connection", connection: { kind: "online" } });
    emit({ kind: "report", report });
    emit({ kind: "connection", connection: lost });
    await untilAborted(signal);
  });
  const fleet = new Fleet(watches);
  fleet.sync(configs);
  expect(fleet.snapshot().printers[0]).toMatchObject({ connection: { kind: "connecting" }, report: null });

  await vi.waitFor(() =>
    expect(fleet.snapshot().printers[0]).toMatchObject({ connection: lost, report, reportedAt: expect.any(String) }),
  );
  await watches.close();
});

const crashes: Record<string, typeof watchPrinter> = {
  "throws at once": () => {
    throw new Error("broken");
  },
  "rejects later": async ({ emit }) => {
    emit({ kind: "report", report });
    await Promise.resolve();
    throw new Error("broken");
  },
};

test.each(Object.entries(crashes))("a driver that %s leaves the other printers running", async (_, crash) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  let emitB: (event: DriverEvent) => void = () => {};
  const watches = new Watches((args) => {
    if (args.config.id === "a") return crash(args);
    emitB = args.emit;
    return untilAborted(args.signal);
  });
  const fleet = new Fleet(watches);
  fleet.sync(configs);
  await vi.waitFor(() => expect(fleet.snapshot().printers[0]?.connection.kind).toBe("offline"));

  emitB({ kind: "connection", connection: { kind: "online" } });
  expect(fleet.snapshot().printers[1]?.connection.kind).toBe("online");
  await watches.close();
});

/** A driver that is slow to let go of the printer, and the order in which it connected and let go. */
function slowDriver() {
  const log: string[] = [];
  let letGo = () => {};
  const watches = new Watches(async ({ config, signal, emit }) => {
    const label = "host" in config ? config.host : config.id;
    log.push(`connect ${label}`);
    emit({ kind: "connection", connection: { kind: "online" } });
    emit({ kind: "report", report });
    await untilAborted(signal);
    await new Promise<void>((resolve) => (letGo = resolve));
    emit({ kind: "connection", connection: { kind: "connecting" } });
    log.push(`closed ${label}`);
  });
  return { log, watches, letGo: () => letGo() };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const kobra = (name: string, host: string, id = "kobra") =>
  PrinterConfig.parse({ id, name, driver: "kobra-lan", model: "Anycubic Kobra X", host });

test("only a printer with other connection settings reconnects, and a removed one leaves", async () => {
  const { log, watches } = slowDriver();
  const fleet = new Fleet(watches);
  const changes = vi.fn();
  fleet.onChange(changes);
  fleet.sync([kobra("A", "192.0.2.1", "a"), kobra("B", "192.0.2.2", "b"), kobra("C", "192.0.2.3", "c")]);
  await settle();

  changes.mockClear();
  fleet.sync([kobra("New name", "192.0.2.1", "a"), kobra("B", "192.0.2.9", "b")]);
  expect(changes).toHaveBeenCalled();
  expect(fleet.snapshot().printers).toMatchObject([
    { id: "a", name: "New name", connection: { kind: "online" }, report },
    { id: "b", connection: { kind: "connecting" }, report: null },
  ]);
  await settle();
  expect(log).toEqual(["connect 192.0.2.1", "connect 192.0.2.2", "connect 192.0.2.3", "connect 192.0.2.9"]);
});

test("a printer is not contacted again until the old connection has closed", async () => {
  const { log, watches, letGo } = slowDriver();
  const fleet = new Fleet(watches);
  fleet.sync([kobra("A", "192.0.2.1", "a")]);
  await settle();
  fleet.sync([kobra("B", "192.0.2.1", "b")]);
  await settle();
  expect(log).toEqual(["connect 192.0.2.1"]);

  letGo();
  await settle();
  expect(log).toEqual(["connect 192.0.2.1", "closed 192.0.2.1", "connect 192.0.2.1"]);
  expect(fleet.snapshot().printers[0]?.connection.kind).toBe("online");
});

test("closing waits for printers that were added later", async () => {
  const { log, watches, letGo } = slowDriver();
  const fleet = new Fleet(watches);
  fleet.sync([]);
  fleet.sync([kobra("A", "192.0.2.1")]);
  await settle();
  const closing = watches.close().then(() => log.push("all closed"));
  await settle();
  letGo();
  await closing;
  expect(log).toEqual(["connect 192.0.2.1", "closed 192.0.2.1", "all closed"]);
});

// In its own process, because the test runner treats any uncaught error as a failed run.
test("an error thrown in a driver's timer is blamed on that driver, and any other error is not", async () => {
  const script = `
    import { Fleet } from "./src/fleet.ts";
    import { Watches, blameDriver } from "./src/watches.ts";
    console.error = () => {};
    const configs = ["a", "b"].map((id) => ({ id, name: id, driver: "simulated", model: "u1" }));
    const watches = new Watches(({ config, emit }) => new Promise(() => {
      emit({ kind: "connection", connection: { kind: "online" } });
      if (config.id === "a") setTimeout(() => { throw new Error("broken"); });
    }));
    const fleet = new Fleet(watches);
    process.on("uncaughtException", (error) => {
      console.log(error.message, blameDriver(error), ...fleet.snapshot().printers.map((p) => p.connection.kind));
    });
    fleet.sync(configs);
    setTimeout(() => { throw new Error("ours"); }, 50);
  `;
  const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "--eval", script], {
    cwd: resolve(import.meta.dirname, ".."),
  });
  expect(stdout.trim().split("\n")).toEqual(["broken true offline online", "ours false offline online"]);
});
