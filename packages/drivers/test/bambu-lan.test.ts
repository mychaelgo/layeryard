import { afterEach, expect, test, vi } from "vitest";
import { type ConfigFor, PrinterConfig } from "@layeryard/core";
import { bambuLanWatcher } from "../src/bambu-lan.ts";
import { type ReadOnlyMqtt, type ReadRequest, openReadOnlyMqtt } from "../src/shared/read-only-mqtt.ts";
import { bambuRequests } from "../src/bambu-lan/requests.ts";
import { type FakeBroker, startFakeBroker } from "./bambu-lan-fake-broker.ts";
import x2d from "./fixtures/bambu-lan-x2d-printing.json" with { type: "json" };
import { closedPort, fastBackoff, silentServer, startWatching } from "./moonraker-harness.ts";

const serial = "TESTSERIAL0001";
const accessCode = "test-code";
const open: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

/** Lets any serial in and stays silent for a wrong one, as the printers do. */
async function fakePrinter(status: object = x2d): Promise<FakeBroker> {
  const broker = await startFakeBroker({
    login: (user) => (user.username === "bblp" && user.password === accessCode ? 0 : 5),
    onPublish: ({ topic, body }, { send }) => {
      if (topic !== `device/${serial}/request`) return;
      if (JSON.stringify(body).includes("pushall")) send(`device/${serial}/report`, status);
      if (JSON.stringify(body).includes("get_version")) {
        send(`device/${serial}/report`, { info: { command: "get_version", module: [{ name: "ota", sw_ver: "01.02.00.00" }] } });
      }
    },
  });
  open.push(broker.close);
  return broker;
}

function connect(port: number, extra: { serial?: string; accessCode?: string } = {}, quietMs = 5_000) {
  const config = PrinterConfig.parse({
    ...{ id: "x2d", name: "X2D", driver: "bambu-lan", model: "X2D", host: "127.0.0.1", serial, accessCode },
    ...extra,
  }) as ConfigFor<"bambu-lan">;
  const timing = { port, connectMs: 500, answerMs: 150, quietMs, reportEveryMs: 5 };
  const watching = startWatching(bambuLanWatcher(timing, fastBackoff), config);
  open.push(watching.stop);
  return watching;
}

test("reports the printer, follows updates and ignores what is not JSON", async () => {
  const broker = await fakePrinter();
  const printer = connect(broker.port);
  await printer.report("firmware", (report) => report.firmware === "01.02.00.00");
  broker.send(`device/${serial}/report`, "not json {");
  broker.send(`device/${serial}/report`, { print: { command: "push_status", msg: 1, bed_temper: 55 } });
  const next = await printer.report("a new bed temperature", (report) => report.bed.current === 55);
  expect(next.bed.target).toBe(70);
});

test("a whole session, with a reconnect and a quiet spell, sends only two reads", async () => {
  const broker = await fakePrinter();
  const printer = connect(broker.port, {}, 40);
  await printer.report("the first report");
  await vi.waitFor(() => expect(broker.published().length).toBeGreaterThan(2));
  broker.dropClients();
  await vi.waitFor(() => expect(broker.logins.length).toBe(2));
  await vi.waitFor(() => expect(broker.openSockets()).toBe(1));
  await printer.stop();

  const bodies = new Set(broker.published().map((message) => `${message.topic} ${JSON.stringify(message.body)}`));
  expect([...bodies].sort()).toEqual([
    `device/${serial}/request {"info":{"sequence_id":"0","command":"get_version"}}`,
    `device/${serial}/request {"pushing":{"command":"pushall"}}`,
  ]);
  const subscribed = broker.received.flatMap((packet) => (packet.cmd === "subscribe" ? packet.subscriptions : []));
  expect(new Set(subscribed.map((subscription) => subscription.topic))).toEqual(new Set([`device/${serial}/report`]));
  const kinds = new Set(broker.received.map((packet) => packet.cmd));
  expect([...kinds].filter((kind) => !["connect", "subscribe", "publish", "pingreq", "disconnect"].includes(kind))).toEqual([]);
});

test("the connection refuses to send anything that is not on the list", async () => {
  expect(Object.keys(bambuRequests(serial))).toEqual(["status", "version"]);
  const broker = await fakePrinter();
  const link = await new Promise<ReadOnlyMqtt<string>>((resolve) => {
    const opened: ReadOnlyMqtt<string> = openReadOnlyMqtt({
      target: { host: "127.0.0.1", port: broker.port },
      login: { username: "bblp", password: accessCode, keepalive: 30 },
      connectMs: 500,
      listenTo: `device/${serial}/report`,
      requests: bambuRequests(serial) as Record<string, ReadRequest>,
      onReady: () => resolve(opened),
      onMessage: () => {},
      explain: () => ({ reason: "", retry: "soon" }),
      dropped: { reason: "", retry: "soon" },
    });
  });
  for (const name of ["pause", "gcode_line", "toString", "__proto__"]) expect(() => link.ask(name)).toThrow("only reads");
  link.end({ reason: "Done", retry: "soon" });
  expect(await link.closed).toEqual({ reason: "Done", retry: "soon" });
  expect(broker.published()).toEqual([]);
});

test("a wrong access code, a wrong serial and a closed port read differently, and none quotes a secret", async () => {
  const broker = await fakePrinter();
  const wrongCode = await connect(broker.port, { accessCode: "bad-code" }).offlineReason();
  expect(wrongCode).toContain("refused the access code");
  const wrongSerial = connect(broker.port, { serial: "OTHERSERIAL" });
  const silent = await wrongSerial.offlineReason();
  expect(silent).toContain("serial number");
  expect(wrongSerial.events).not.toContainEqual({ kind: "connection", connection: { kind: "online" } });
  const closed = await connect(await closedPort()).offlineReason();
  expect(closed).toContain("local connection is closed");
  for (const reason of [wrongCode, silent, closed]) expect(reason).not.toMatch(/bad-code|test-code|SERIAL/);
});

test("a printer that leaves out its nozzles is not blamed on the serial number", async () => {
  const { device: _, nozzle_temper: __, ...print } = x2d.print;
  const printer = connect((await fakePrinter({ print })).port);
  const reason = await printer.offlineReason();
  expect(reason).toContain("does not send its nozzle temperatures");
  expect(reason).not.toContain("serial");
  expect(printer.events).not.toContainEqual({ kind: "connection", connection: { kind: "online" } });
});

test("an address that never answers is named, and stopping still works", async () => {
  const server = await silentServer();
  open.push(server.close);
  const printer = connect(server.port);
  expect(await printer.offlineReason()).toContain("No answer from");
  await printer.stop();
  await connect(server.port).stop();
});

test("a refused login is not retried quickly", async () => {
  const broker = await fakePrinter();
  await connect(broker.port, { accessCode: "bad-code" }).offlineReason();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(broker.logins).toHaveLength(1);
});

test("stopping closes the connection, at any moment", async () => {
  const broker = await fakePrinter();
  const printer = connect(broker.port);
  await printer.report("the first report");
  await printer.stop();
  await vi.waitFor(() => expect(broker.openSockets()).toBe(0));
  await connect(broker.port).stop();
  await connect(await closedPort()).stop();
});
