import { createCipheriv, createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, test, vi } from "vitest";
import { type ConfigFor, PrinterConfig } from "@layeryard/core";
import { kobraLanWatcher } from "../src/kobra-lan.ts";
import { callPrinter } from "../src/kobra-lan/handshake.ts";
import { WEB_CALLS, kobraRequests } from "../src/kobra-lan/requests.ts";
import { startFakeBroker, testCert, testKey } from "./bambu-lan-fake-broker.ts";
import infoPrinting from "./fixtures/kobra-lan-info-printing.json" with { type: "json" };
import spools from "./fixtures/kobra-lan-spools.json" with { type: "json" };
import { closedPort, fastBackoff, silentServer, startWatching } from "./moonraker-harness.ts";

const token = "TESTTOKENFIRST16TESTTOKENSECOND1";
const iv = "TESTVECTOR16CHAR";
const login = {
  username: "test-user",
  password: "test-password",
  deviceId: "test-device",
  modeId: "20030",
  devicecrt: testCert.toString(),
  devicepk: testKey.toString(),
};
const report = (kind: string) => `anycubic/anycubicCloud/v1/printer/public/20030/test-device/${kind}/report`;
const md5 = (text: string) => createHash("md5").update(text).digest("hex");

const open: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

async function fakePrinter(options: { info?: object; ctrlCode?: number; taken?: boolean; password?: () => string; status?: object } = {}) {
  const calls: string[] = [];
  const web = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://printer");
    calls.push(`${request.method} ${url.pathname}`);
    const answer = (body: object) => response.end(JSON.stringify(body));
    if (url.pathname === "/info") return answer(options.info ?? { token, modelName: "Test" });
    const { ts, nonce, sign } = Object.fromEntries(url.searchParams);
    if (sign !== md5(md5(token.slice(0, 16)) + ts + nonce)) return answer({ code: 401 });
    if (options.ctrlCode) return answer({ code: options.ctrlCode });
    const cipher = createCipheriv("aes-128-cbc", token.slice(16, 32), iv);
    const info = Buffer.concat([cipher.update(JSON.stringify(login)), cipher.final()]).toString("base64");
    answer({ code: 200, data: { info, token: iv } });
  });
  await new Promise<void>((resolve) => web.listen(0, "127.0.0.1", resolve));
  open.push(() => new Promise((resolve) => web.close(() => resolve())));

  const broker = await startFakeBroker({
    login: ({ username, password }) => {
      if (options.taken) return 3;
      return username === login.username && password === (options.password?.() ?? login.password) ? 0 : 5;
    },
    onPublish: ({ topic }, { send }) => {
      if (topic.endsWith("/info")) send(report("info"), options.status ?? infoPrinting);
      if (topic.endsWith("/multiColorBox")) send(report("multiColorBox"), spools);
      send(report("print").replace("report", "response"), { state: "free", code: 200 });
    },
  });
  open.push(broker.close);
  return { broker, calls, webPort: (web.address() as AddressInfo).port, mqttPort: broker.port };
}

function connect(ports: { webPort: number; mqttPort: number }, quietMs = 5_000) {
  const config = PrinterConfig.parse({ id: "kobra-x", name: "Kobra X", driver: "kobra-lan", model: "Kobra X", host: "127.0.0.1" });
  const { webPort, mqttPort } = ports;
  const timing = { webPort, mqttPort, connectMs: 500, answerMs: 150, quietMs, reportEveryMs: 5 };
  const watching = startWatching(kobraLanWatcher(timing, fastBackoff), config as ConfigFor<"kobra-lan">);
  open.push(watching.stop);
  return watching;
}

test("logs in, reports the printer and follows its updates", async () => {
  const printer = await fakePrinter();
  const watching = connect(printer);
  const first = await watching.report("spools", (made) => made.feeders.length > 0);
  expect(first.firmware).toBe("2.0.0-test");
  printer.broker.send(report("tempature"), { data: { curr_hotbed_temp: 44 } });
  await watching.report("a new bed temperature", (made) => made.bed.current === 44 && made.bed.target === 60);
});

test("a whole session, with a reconnect and a quiet spell, makes two web calls and sends three reads", async () => {
  const printer = await fakePrinter();
  const watching = connect(printer, 40);
  await watching.report("the first report");
  await vi.waitFor(() => expect(printer.broker.published().length).toBeGreaterThan(3));
  printer.broker.dropClients();
  await vi.waitFor(() => expect(printer.broker.logins).toHaveLength(2));
  await vi.waitFor(() => expect(printer.broker.published().length).toBeGreaterThan(8));
  await watching.stop();

  // The login is kept, so a reconnect does not ask the printer for another one.
  expect(printer.calls).toEqual(["GET /info", "POST /ctrl"]);
  const sent = printer.broker.published().map(({ topic, body }) => {
    const { type, action, data } = body as { type: string; action: string; data: unknown };
    return `${topic.split("/").slice(0, 5).join("/")} ${topic.split("/").at(-1)} ${type}/${action} ${data}`;
  });
  const prefix = "anycubic/anycubicCloud/v1/slicer/printer";
  expect([...new Set(sent)].sort()).toEqual([
    `${prefix} info info/query null`,
    `${prefix} multiColorBox multiColorBox/getInfo null`,
    `${prefix} print print/query null`,
  ]);
});

test("the lists of web calls and requests hold only reads, and nothing else gets out", () => {
  expect(WEB_CALLS).toEqual({ info: { method: "GET", path: "/info" }, login: { method: "POST", path: "/ctrl" } });
  expect(Object.keys(kobraRequests(login))).toEqual(["info", "print", "spools"]);
  const target = { host: "127.0.0.1", port: 1, timeoutMs: 10, signal: new AbortController().signal };
  expect(() => callPrinter("gcode_upload" as never, {}, target)).toThrow("only reads");
});

test("a printer that another program holds is left alone for the long delay", async () => {
  const printer = await fakePrinter({ taken: true });
  const reason = await connect(printer).offlineReason();
  expect(reason).toContain("only one at a time");
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(printer.broker.logins).toHaveLength(1);
  await vi.waitFor(() => expect(printer.broker.logins).toHaveLength(2));
  expect((printer.broker.logins[1] ?? 0) - (printer.broker.logins[0] ?? 0)).toBeGreaterThanOrEqual(395);
  expect(printer.calls).toHaveLength(2);
});

test("being dropped also waits the long delay, in case another program took over", async () => {
  const printer = await fakePrinter();
  const watching = connect(printer);
  await watching.report("the first report");
  printer.broker.dropClients();
  expect(await watching.offlineReason()).toContain("closed the connection");
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(printer.broker.logins).toHaveLength(1);
});

test("a printer that leaves out its temperatures is not told to restart", async () => {
  const watching = connect(await fakePrinter({ status: { data: { state: "free" } } }));
  const reason = await watching.offlineReason();
  expect(reason).toContain("does not send its bed temperature or its nozzle temperature");
  expect(watching.events).not.toContainEqual({ kind: "connection", connection: { kind: "online" } });
});

test("an address that never answers is named, at either port, and stopping still works", async () => {
  const server = await silentServer();
  open.push(server.close);
  const { webPort } = await fakePrinter();
  for (const ports of [{ webPort: server.port, mqttPort: 1 }, { webPort, mqttPort: server.port }]) {
    const watching = connect(ports);
    expect(await watching.offlineReason()).toContain("No answer from");
    await watching.stop();
    await connect(ports).stop();
  }
});

test("a refused login is fetched again before the next try", async () => {
  let accepted = "changed-since";
  const printer = await fakePrinter({ password: () => accepted });
  const watching = connect(printer);
  expect(await watching.offlineReason()).toContain("refused the login");
  accepted = login.password;
  await watching.report("a report after the second login");
  expect(printer.calls).toHaveLength(4);
});

test("LAN mode off, too many programs and a closed port read differently, and none quotes a secret", async () => {
  const off = await connect(await fakePrinter({ info: { modelName: "Test" } })).offlineReason();
  expect(off).toContain("Turn on LAN mode");
  const full = await connect(await fakePrinter({ ctrlCode: 19002 })).offlineReason();
  expect(full).toContain("too many programs");
  const closed = await connect({ webPort: await closedPort(), mqttPort: 1 }).offlineReason();
  expect(closed).toContain("refused port");
  expect(closed).toContain("LAN mode");
  for (const reason of [off, full, closed]) expect(reason).not.toMatch(/TESTTOKEN|test-(user|password|device)/);
});

test("stopping closes the connection, at any moment", async () => {
  const printer = await fakePrinter();
  const watching = connect(printer);
  await watching.report("the first report");
  await watching.stop();
  await vi.waitFor(() => expect(printer.broker.openSockets()).toBe(0));
  await connect(printer).stop();
});
