import { afterEach, expect, test, vi } from "vitest";
import { type ConfigFor, PrinterConfig } from "@layeryard/core";
import { moonrakerWatcher } from "../src/moonraker.ts";
import { ALLOWED_METHODS, encodeRequest } from "../src/moonraker/requests.ts";
import { type FakeMoonraker, startFakeMoonraker } from "./moonraker-fake.ts";
import { closedPort, fastBackoff, silentServer, startWatching } from "./moonraker-harness.ts";
import u1 from "./fixtures/moonraker-u1-printing.json" with { type: "json" };

const watch = moonrakerWatcher({ answerMs: 500, pingMs: 1_000, reportEveryMs: 5 }, fastBackoff);
const open: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

async function fake(options: Partial<Parameters<typeof startFakeMoonraker>[0]> = {}): Promise<FakeMoonraker> {
  const server = await startFakeMoonraker({ status: u1, ...options });
  open.push(server.close);
  return server;
}

function connect(port: number, extra: { apiKey?: string; host?: string } = {}) {
  const config = { id: "u1", name: "U1", driver: "moonraker", model: "U1", host: "127.0.0.1", port, ...extra };
  const watching = startWatching(watch, PrinterConfig.parse(config) as ConfigFor<"moonraker">);
  open.push(watching.stop);
  return watching;
}

test("reports the printer, then follows its updates", async () => {
  const server = await fake();
  const printer = connect(server.port);
  expect((await printer.report("the first report")).firmware).toBe("1.2.3-test");
  expect(printer.events.slice(0, 2)).toMatchObject([
    { connection: { kind: "connecting" } },
    { connection: { kind: "online" } },
  ]);
  server.update({ heater_bed: { temperature: 42 } });
  const next = await printer.report("a new bed temperature", (report) => report.bed.current === 42);
  expect(next.bed.target).toBe(60);
});

test("a whole session, with a reconnect, sends only what is on the list", async () => {
  const server = await fake();
  const printer = connect(server.port);
  await printer.report("the first report");
  server.dropClients();
  await vi.waitFor(() => expect(server.received).toHaveLength(8));
  server.notify("notify_klippy_ready");
  await vi.waitFor(() => expect(server.received).toHaveLength(11));
  await printer.stop();
  expect(server.received.map((message) => message.method).filter((m) => !ALLOWED_METHODS.includes(m as never))).toEqual([]);
});

test("the encoder refuses anything that is not on the list", () => {
  for (const method of ["printer.gcode.script", "printer.print.start", "printer.emergency_stop", "server.files.delete_file"]) {
    expect(() => encodeRequest({ method } as never, 1)).toThrow("only reads");
  }
  expect([...ALLOWED_METHODS]).toEqual([
    "server.connection.identify",
    "printer.info",
    "printer.objects.list",
    "printer.objects.subscribe",
  ]);
});

test("a missing or wrong API key is named, at the upgrade or after it", async () => {
  const inside = await fake({ apiKey: "right-key" });
  expect(await connect(inside.port).offlineReason()).toContain("wants an API key");
  const wrong = await connect(inside.port, { apiKey: "wrong-key" }).offlineReason();
  expect(wrong).toContain("refused the API key");
  expect(wrong).not.toContain("wrong-key");
  await connect(inside.port, { apiKey: "right-key" }).report("a report with the right key");

  const atUpgrade = await fake({ refuseUpgrade: 401 });
  expect(await connect(atUpgrade.port).offlineReason()).toContain("wants an API key");
});

test("a refused connection, a wrong address and a wrong service read differently", async () => {
  expect(await connect(await closedPort()).offlineReason()).toContain("refused port");
  expect(await connect(7125, { host: "http://192.0.2.5" }).offlineReason()).toContain("only an address");
  expect(await connect((await fake({ refuseUpgrade: 404 })).port).offlineReason()).toContain("not Moonraker");
});

test("an address that never answers is named, and stopping still works", async () => {
  const server = await silentServer();
  open.push(server.close);
  const printer = connect(server.port);
  expect(await printer.offlineReason()).toContain("No answer from");
  await printer.stop();
  await connect(server.port).stop();
});

test("a printer that leaves out a temperature is not blamed on the config", async () => {
  const { heater_bed: _, ...status } = u1;
  expect(await connect((await fake({ status })).port).offlineReason()).toContain("does not send its bed temperature");
});

test("a printer whose firmware is down is offline, not idle", async () => {
  const printer = connect((await fake({ klipper: "missing" })).port);
  expect(await printer.offlineReason()).toContain("Klipper");
  expect(printer.events.some((event) => event.kind === "report")).toBe(false);
  expect(await connect((await fake({ klipper: "startup" })).port).offlineReason()).toContain("starting up");
});

test("reconnects after a drop and keeps one offline time while it retries", async () => {
  const server = await fake();
  const printer = connect(server.port);
  await printer.report("the first report");
  server.dropClients();
  await printer.until("online again", (events) =>
    events.filter((event) => event.kind === "connection" && event.connection.kind === "online").length === 2
      ? true
      : undefined,
  );

  const refused = connect(await closedPort());
  await refused.offlineReason();
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(refused.events).toHaveLength(2);
});

test("stopping closes the connection and goes quiet", async () => {
  const server = await fake();
  const printer = connect(server.port);
  await printer.report("the first report");
  await printer.stop();
  const seen = printer.events.length;
  server.update({ heater_bed: { temperature: 1 } });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(printer.events).toHaveLength(seen);
  expect(printer.events.some((event) => event.kind === "connection" && event.connection.kind === "offline")).toBe(false);
});
