import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { type Connection, PrinterConfig } from "@layeryard/core";
import type { DriverEvent, watchPrinter } from "@layeryard/drivers";
import { afterEach, expect, test, vi } from "vitest";
import { Fleet } from "../src/fleet.ts";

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
  const stop = new AbortController();
  const fleet = new Fleet(configs, async ({ signal, emit }) => {
    emit({ kind: "connection", connection: { kind: "online" } });
    emit({ kind: "report", report });
    emit({ kind: "connection", connection: lost });
    await untilAborted(signal);
  });
  expect(fleet.snapshot().printers[0]).toMatchObject({ connection: { kind: "connecting" }, report: null });

  const running = fleet.run(stop.signal);
  expect(fleet.snapshot().printers[0]).toMatchObject({ connection: lost, report, reportedAt: expect.any(String) });
  stop.abort();
  await running;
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
  const stop = new AbortController();
  let emitB: (event: DriverEvent) => void = () => {};
  const fleet = new Fleet(configs, (args) => {
    if (args.config.id === "a") return crash(args);
    emitB = args.emit;
    return untilAborted(args.signal);
  });
  const running = fleet.run(stop.signal);
  await vi.waitFor(() => expect(fleet.snapshot().printers[0]?.connection.kind).toBe("offline"));

  emitB({ kind: "connection", connection: { kind: "online" } });
  expect(fleet.snapshot().printers[1]?.connection.kind).toBe("online");
  stop.abort();
  await running;
});

// In its own process, because the test runner treats any uncaught error as a failed run.
test("an error thrown in a driver's timer is blamed on that driver, and any other error is not", async () => {
  const script = `
    import { Fleet, blameDriver } from "./src/fleet.ts";
    console.error = () => {};
    const configs = ["a", "b"].map((id) => ({ id, name: id, driver: "simulated", model: "u1" }));
    const fleet = new Fleet(configs, ({ config, emit }) => new Promise(() => {
      emit({ kind: "connection", connection: { kind: "online" } });
      if (config.id === "a") setTimeout(() => { throw new Error("broken"); });
    }));
    process.on("uncaughtException", (error) => {
      console.log(error.message, blameDriver(error), ...fleet.snapshot().printers.map((p) => p.connection.kind));
    });
    fleet.run(new AbortController().signal);
    setTimeout(() => { throw new Error("ours"); }, 50);
  `;
  const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "--eval", script], {
    cwd: resolve(import.meta.dirname, ".."),
  });
  expect(stdout.trim().split("\n")).toEqual(["broken true offline online", "ours false offline online"]);
});
