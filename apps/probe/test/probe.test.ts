import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { Config, PrinterReport } from "@layeryard/core";
import type { DriverEvent, watchPrinter } from "@layeryard/drivers";
import { readConfig } from "../src/config.ts";
import { probe } from "../src/probe.ts";

const secrets = { serial: "SERIAL-SENTINEL", accessCode: "CODE-SENTINEL", apiKey: "KEY-SENTINEL" };
const config = Config.parse({
  printers: [
    { id: "x2d", name: "X2D", driver: "bambu-lan", model: "X2D", host: "127.0.0.1", ...secrets },
    { id: "u1", name: "U1", driver: "moonraker", model: "U1", host: "127.0.0.1", ...secrets },
  ],
});

const report = PrinterReport.parse({
  activity: {
    kind: "printing",
    job: { name: "Hook", progressPct: 41.6, layer: { current: 5, total: 12 }, remainingSeconds: 4500, usesSlots: ["a1"] },
  },
  tools: [
    { id: "left", label: "Left nozzle", nozzleDiameterMm: 0.4, temperature: { current: 219.6, target: 220 }, loadedSlot: "a1" },
    { id: "right", label: "Right nozzle", nozzleDiameterMm: null, temperature: { current: 30, target: 0 }, loadedSlot: null },
  ],
  feeders: [
    {
      id: "ams-a",
      kind: "ams",
      label: "AMS A",
      humidityPct: 24,
      slots: [
        {
          id: "a1",
          label: "A1",
          filament: { material: "PLA", name: "PLA Basic", colors: ["#ffffff"], remainingPct: 62 },
          reaches: ["left", "right"],
        },
        { id: "a2", label: "A2", filament: null, reaches: ["left", "right"] },
      ],
    },
  ],
  bed: { current: 60, target: 60 },
  chamber: null,
  firmware: "01.02.03.04",
});

async function run(printerId: string | null, events: (id: string) => DriverEvent[]) {
  const lines: string[] = [];
  let open = 0;
  const watch: typeof watchPrinter = ({ config, signal, emit }) => {
    expect(lines[0]).toContain("only reads");
    open += 1;
    for (const event of events(config.id)) emit(event);
    return new Promise((resolve) =>
      signal.addEventListener("abort", () => {
        open -= 1;
        resolve();
      }),
    );
  };
  const ok = await probe({
    config,
    printerId,
    watch,
    print: (line) => lines.push(line),
    signal: new AbortController().signal,
    limitMs: 30,
    settleMs: 5,
  });
  expect(open).toBe(0);
  return { ok, text: lines.join("\n") };
}

const online: DriverEvent = { kind: "connection", connection: { kind: "online" } };
const offline = (reason: string): DriverEvent => ({
  kind: "connection",
  connection: { kind: "offline", since: "2026-12-16T08:00:00Z", reason },
});

test("prints what the printer reported", async () => {
  const { ok, text } = await run("x2d", () => [online, { kind: "report", report }]);
  expect(ok).toBe(true);
  expect(text).toBe(`This only reads. It does not move, heat, start, stop or change anything on a printer.

X2D (X2D, bambu-lan driver at 127.0.0.1)
  Connection Online
  Firmware   01.02.03.04
  Activity   Printing Hook, 42%, layer 5 of 12, 1 h 15 min left, using A1
  Bed        60 °C, set to 60 °C
  Chamber    not reported
  Tools
    Left nozzle: 220 °C, set to 220 °C, 0.4 mm nozzle, loaded from A1
    Right nozzle: 30 °C, no target set, nozzle size not reported, nothing loaded
  Slots
    AMS A, humidity 24%
      A1: PLA Basic, #ffffff, 62% left, feeds Left nozzle or Right nozzle
      A2: no filament reported, feeds Left nozzle or Right nozzle`);
});

test("without an id it tries every printer, and one silent printer makes it fail", async () => {
  const { ok, text } = await run(null, (id) => (id === "u1" ? [{ kind: "report", report }] : [offline("Switched off")]));
  expect(ok).toBe(false);
  expect(text).toContain("Offline. Switched off");
  expect(text).toContain("No report within");
  expect(text).toContain("U1 (U1, moonraker driver at 127.0.0.1)");
});

test("an unknown id lists the ids that exist", async () => {
  const { ok, text } = await run("nope", () => []);
  expect(ok).toBe(false);
  expect(text).toContain("x2d, u1");
});

test("no secret is printed, even if a driver lets one slip", async () => {
  const { text } = await run(null, () => [offline(Object.values(secrets).join(" "))]);
  expect(text).toContain("[hidden]");
  for (const secret of Object.values(secrets)) expect(text).not.toContain(secret);
});

test("a broken config file is explained without quoting it", async () => {
  const folder = await mkdtemp(join(tmpdir(), "layeryard-probe-"));
  const path = join(folder, "config.json");
  const problem = async (text: string) => {
    await writeFile(path, text);
    return readConfig(folder, { LAYERYARD_CONFIG: path }).then(
      () => "no problem",
      (error: Error) => error.message,
    );
  };
  try {
    expect(await problem(`{"accessCode": "${secrets.accessCode}" oops`)).toMatch(/not valid JSON(?!.*SENTINEL)/s);
    const printer = { ...config.printers[0], serial: 5 };
    expect(await problem(JSON.stringify({ printers: [printer] }))).toMatch(/printers\.0\.serial(?!.*SENTINEL)/s);
    expect(await readConfig(folder, {}).catch((error: Error) => error.message)).toContain("layeryard.config.json");
  } finally {
    await rm(folder, { recursive: true });
  }
});
