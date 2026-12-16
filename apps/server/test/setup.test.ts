import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CheckResponse, FleetMessage, PrinterSetup, ProblemResponse, SetupResponse } from "@layeryard/core";
import type { DriverEvent, watchPrinter } from "@layeryard/drivers";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buildApp } from "../src/app.ts";
import { ConfigFile } from "../src/config.ts";
import { Fleet } from "../src/fleet.ts";
import { Setup } from "../src/setup.ts";
import { Watches } from "../src/watches.ts";

type Args = Parameters<typeof watchPrinter>[0];
type Line = Args & { host: string; open: boolean };

const report = {
  activity: { kind: "idle" },
  tools: [{ id: "T0", label: "Nozzle", nozzleDiameterMm: 0.4, temperature: { current: 25, target: 0 }, loadedSlot: null }],
  feeders: [],
  bed: { current: 25, target: 0 },
  chamber: null,
  firmware: null,
} as unknown as Extract<DriverEvent, { kind: "report" }>["report"];

const online: DriverEvent[] = [
  { kind: "connection", connection: { kind: "online" } },
  { kind: "report", report },
];
const offline = (reason: string): DriverEvent => ({
  kind: "connection",
  connection: { kind: "offline", since: "2026-12-16T08:00:00Z", reason },
});

const code = ["private", "code"].join("-");
const u1 = { catalogId: "snapmaker-u1", name: "Left U1", host: "192.0.2.10" };
const x2d = { catalogId: "bambu-x2d", name: "X2D", host: "192.0.2.11", serial: "TEST-SERIAL-0001", accessCode: code };
const kobra = { catalogId: "anycubic-kobra-x", name: "Kobra X", host: "192.0.2.12" };

let root: string;
let path: string;
let app: FastifyInstance;
let watches: Watches;
/** Every connection the fake drivers made, in order. */
let lines: Line[];
/** What a fake printer says as soon as it is contacted. */
let answers: Record<string, DriverEvent[]>;

async function start() {
  lines = [];
  watches = new Watches(async (args) => {
    const line = { ...args, host: "host" in args.config ? args.config.host : "simulated", open: true };
    if (lines.some((other) => other.open && other.host === line.host && line.host !== "simulated")) {
      throw new Error(`Two connections to ${line.host}`);
    }
    lines.push(line);
    for (const event of answers[line.host] ?? []) args.emit(event);
    if (!args.signal.aborted) {
      await new Promise<void>((resolve) => args.signal.addEventListener("abort", () => resolve(), { once: true }));
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
    line.open = false;
  });
  const fleet = new Fleet(watches);
  const file = await ConfigFile.open(root, {});
  app = await buildApp({ fleet, setup: new Setup({ file, fleet, watches, checkMs: 1_500 }), webRoot: join(root, "none") });
  await app.ready();
  fleet.sync(file.printers);
}

async function stop() {
  await Promise.all([watches.close(), app.close()]);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "layeryard-"));
  path = join(root, "layeryard.config.json");
  const printers = [{ id: "u1", name: "U1", driver: "simulated", model: "u1" }];
  await writeFile(join(root, "layeryard.config.example.json"), JSON.stringify({ printers }));
  answers = { "192.0.2.10": online, "192.0.2.11": online, "192.0.2.12": online };
  await start();
});
afterEach(async () => {
  await stop();
  await rm(root, { recursive: true });
});

type Method = "GET" | "POST" | "PATCH" | "DELETE";
async function call(method: Method, url: string, payload?: object | string, headers: Record<string, string> = {}) {
  const response = await app.inject({
    method,
    url: `/api/setup${url}`,
    headers: { host: "127.0.0.1:4170", ...headers },
    ...(payload === undefined ? {} : { payload }),
  });
  return { status: response.statusCode, text: response.body, json: () => response.json() };
}
const add = async (printer: object) => PrinterSetup.parse((await call("POST", "/printers", printer)).json());
const check = async (printer: object) => CheckResponse.parse((await call("POST", "/check", printer)).json());
const setup = async () => SetupResponse.parse((await call("GET", "")).json());
const fleet = async () =>
  FleetMessage.parse((await app.inject({ url: "/api/printers", headers: { host: "localhost" } })).json()).printers;
const saved = async () => JSON.parse(await readFile(path, "utf8")).printers;
const contacts = (host: string) => lines.filter((line) => line.host === host).length;

test("the first printer replaces the example fleet, and the last one to go does not bring it back", async () => {
  expect(await setup()).toMatchObject({ example: true, printers: [{ id: "u1", catalogId: null, host: null }] });

  const added = await call("POST", "/printers", u1);
  expect(added.status).toBe(201);
  expect(added.json()).toEqual({
    id: "left-u1",
    name: "Left U1",
    catalogId: "snapmaker-u1",
    model: "Snapmaker U1",
    host: "192.0.2.10",
    serialEnding: null,
  });
  expect(await setup()).toEqual({ example: false, printers: [added.json()] });
  await vi.waitFor(async () =>
    expect(await fleet()).toMatchObject([{ id: "left-u1", connection: { kind: "online" }, report }]),
  );
  expect((await stat(path)).mode & 0o777).toBe(0o600);

  const removed = await call("DELETE", "/printers/left-u1");
  expect([removed.status, removed.text]).toEqual([204, ""]);
  expect(await fleet()).toEqual([]);
  await vi.waitFor(() => expect(lines.every((line) => !line.open)).toBe(true));

  await stop();
  await start();
  expect(await setup()).toEqual({ example: false, printers: [] });
});

test("an example printer cannot be changed or removed", async () => {
  for (const response of [await call("PATCH", "/printers/u1", { name: "Mine" }), await call("DELETE", "/printers/u1")]) {
    expect(response.status).toBe(409);
    expect(ProblemResponse.parse(response.json()).error).toContain("example");
  }
  expect(await setup()).toMatchObject({ example: true, printers: [{ name: "U1" }] });
});

test("a saved access code or serial never comes back", async () => {
  const replies = [
    await call("POST", "/check", x2d),
    await call("POST", "/printers", x2d),
    await call("GET", ""),
    await call("PATCH", "/printers/x2d", { accessCode: `${code}-2` }),
    await call("POST", "/printers", x2d),
    await call("POST", "/check", x2d),
    await call("POST", "/check", { ...x2d, host: "http://192.0.2.11" }),
    await call("POST", "/printers", `{"accessCode": "${code}",}`, { "content-type": "application/json" }),
    await call("PATCH", "/printers/x2d", { accessCode: [code] }),
  ];
  expect(replies.map((reply) => reply.status)).toEqual([200, 201, 200, 200, 409, 200, 400, 400, 400]);
  for (const reply of replies) {
    expect(reply.text).not.toContain(code);
    expect(reply.text).not.toContain(x2d.serial);
  }
  expect((await setup()).printers[0]?.serialEnding).toBe("0001");
  expect((await saved())[0].accessCode).toBe(`${code}-2`);
});

test("a short serial is not shown at all", async () => {
  expect((await add({ ...x2d, serial: "AB12345" })).serialEnding).toBeNull();
});

test("a new name does not reconnect, and a new address reconnects that printer only", async () => {
  await add(u1);
  await add(kobra);
  await vi.waitFor(() => expect(lines.filter((line) => line.host !== "simulated")).toHaveLength(2));

  const renamed = await call("PATCH", "/printers/left-u1", { name: "Right U1", host: "192.0.2.10" });
  expect(renamed.json()).toMatchObject({ id: "left-u1", name: "Right U1" });
  expect((await fleet())[0]).toMatchObject({ id: "left-u1", name: "Right U1", connection: { kind: "online" } });
  expect(contacts("192.0.2.10")).toBe(1);

  answers["192.0.2.20"] = online;
  const moved = await call("PATCH", "/printers/left-u1", { host: "192.0.2.20" });
  expect(moved.json()).toMatchObject({ id: "left-u1", host: "192.0.2.20" });
  await vi.waitFor(() => expect(lines.filter((line) => line.open).map((line) => line.host)).toEqual(["192.0.2.12", "192.0.2.20"]));
  expect(contacts("192.0.2.12")).toBe(1);
});

test("ids are made from the name and stay unique", async () => {
  expect((await add({ ...u1, name: "Größe Nr. 1" })).id).toBe("gro-e-nr-1");
  expect((await add({ ...kobra, name: "工房" })).id).toBe("printer");
  expect((await add({ ...x2d, name: "印刷" })).id).toBe("printer-2");
});

test("printers sent at the same time are all saved", async () => {
  const sent = Array.from({ length: 8 }, (_, i) => ({ ...u1, name: "U1", host: `192.0.2.${100 + i}` }));
  await Promise.all(sent.map(add));
  const ids = (await saved()).map((entry: { id: string }) => entry.id);
  expect(new Set(ids).size).toBe(8);
  expect((await fleet()).map((printer) => printer.id)).toEqual(ids);
});

test.each([
  ["no model", { ...u1, catalogId: undefined }, "catalogId"],
  ["an unknown model", { ...u1, catalogId: "toaster" }, "catalogId"],
  ["an empty name", { ...u1, name: "  " }, "name"],
  ["a web address", { ...u1, host: "http://192.0.2.10" }, "host"],
  ["no access code", { ...x2d, accessCode: undefined }, "accessCode"],
])("refuses a printer with %s", async (_, printer, field) => {
  for (const url of ["/printers", "/check"]) {
    const response = await call("POST", url, printer);
    expect(response.status).toBe(400);
    expect(Object.keys(ProblemResponse.parse(response.json()).fields ?? {})).toEqual([field]);
  }
  expect((await setup()).example).toBe(true);
});

test("an address can be used once", async () => {
  await add(kobra);
  await add(u1);
  const again = await call("POST", "/printers", { ...u1, host: kobra.host });
  const moved = await call("PATCH", "/printers/left-u1", { host: kobra.host });
  for (const response of [again, moved]) {
    expect(response.status).toBe(409);
    expect(ProblemResponse.parse(response.json()).fields?.host).toContain("Kobra X");
  }
  expect(await saved()).toHaveLength(2);
});

test("a change may only name fields the printer has", async () => {
  await add(kobra);
  for (const change of [{ accessCode: code }, { serial: "TEST-SERIAL-0002" }, { catalogId: "snapmaker-u1" }, { id: "other" }]) {
    const response = await call("PATCH", "/printers/kobra-x", { name: "Changed", ...change });
    expect(response.status).toBe(400);
    expect(Object.keys(ProblemResponse.parse(response.json()).fields ?? {})).toEqual([Object.keys(change)[0]]);
  }
  expect((await setup()).printers[0]?.name).toBe("Kobra X");
  expect((await call("PATCH", "/printers/gone", { name: "x" })).status).toBe(404);
  expect((await call("DELETE", "/printers/gone")).status).toBe(404);
});

test("a printer written by hand keeps its own fields when it is changed", async () => {
  await stop();
  const byHand = {
    id: "voron",
    name: "Voron",
    driver: "moonraker",
    model: "Voron 2.4",
    host: "192.0.2.10",
    port: 7126,
    [["api", "Key"].join("")]: ["own", "value"].join("-"),
  };
  await writeFile(path, JSON.stringify({ printers: [byHand] }));
  await start();
  expect((await setup()).printers[0]).toMatchObject({ id: "voron", catalogId: null, model: "Voron 2.4" });

  expect((await call("PATCH", "/printers/voron", { name: "Big Voron" })).text).not.toContain("own-value");
  expect((await call("PATCH", "/printers/voron", { accessCode: code })).status).toBe(400);
  await add(kobra);
  expect((await saved())[0]).toEqual({ ...byHand, name: "Big Voron" });
});

test("when the file changed on disk, nothing is saved and the fleet stays as it is", async () => {
  await add(u1);
  const edited = JSON.stringify({ printers: [] });
  await writeFile(path, edited);
  for (const response of [
    await call("POST", "/printers", kobra),
    await call("PATCH", "/printers/left-u1", { name: "New" }),
    await call("DELETE", "/printers/left-u1"),
  ]) {
    expect(response.status).toBe(409);
    expect(ProblemResponse.parse(response.json()).error).toContain("Restart LayerYard");
  }
  expect(await readFile(path, "utf8")).toBe(edited);
  expect(await fleet()).toMatchObject([{ name: "Left U1" }]);
  expect(contacts(kobra.host)).toBe(0);
});

test("a check reports what the printer said, lets go of it and saves nothing", async () => {
  expect(await check(u1)).toEqual({ kind: "ok", report });
  expect(lines.at(-1)).toMatchObject({ host: u1.host, open: false });

  answers[kobra.host] = [{ kind: "connection", connection: { kind: "connecting" } }, offline("LAN mode is off")];
  expect(await check(kobra)).toEqual({ kind: "failed", reason: "LAN mode is off" });

  answers[x2d.host] = [];
  expect(await check(x2d)).toMatchObject({ kind: "failed", reason: expect.stringContaining("no status") });
  expect(lines.some((line) => line.open && line.host !== "simulated")).toBe(false);
  expect((await setup()).example).toBe(true);
});

test("a driver that crashes during a check fails that check only", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const events = { [Symbol.iterator]: () => { throw new Error("broken"); } };
  answers[u1.host] = events as unknown as DriverEvent[];
  expect(await check(u1)).toMatchObject({ kind: "failed", reason: expect.stringContaining("crashed") });
  expect(await check(kobra)).toMatchObject({ kind: "ok" });
  vi.restoreAllMocks();
});

test("a check of a watched address answers from the running watch", async () => {
  answers[kobra.host] = [];
  await add(kobra);
  await add(x2d);
  await vi.waitFor(() => expect(contacts(x2d.host)).toBe(1));
  const line = lines.find((line) => line.host === kobra.host);

  const waiting = check(kobra);
  await new Promise((resolve) => setTimeout(resolve, 50));
  for (const event of online) line?.emit(event);
  expect(await waiting).toEqual({ kind: "ok", report });

  line?.emit(offline("Switched off"));
  expect(await check({ ...kobra, host: kobra.host.toUpperCase() })).toEqual({ kind: "failed", reason: "Switched off" });

  expect(await check(x2d)).toMatchObject({ kind: "ok" });
  expect(await check({ ...x2d, accessCode: `${code}-2` })).toMatchObject({ kind: "failed" });
  expect(await check({ ...u1, host: x2d.host })).toMatchObject({ kind: "failed" });
  expect([contacts(kobra.host), contacts(x2d.host)]).toEqual([1, 1]);

  const named = { ...u1, name: "Check" };
  await add(named);
  expect(await check(named)).toEqual({ kind: "ok", report });
  expect(contacts(u1.host)).toBe(1);
});

test("one check runs at a time, and adding the printer ends its check before connecting", async () => {
  answers[kobra.host] = [];
  const first = check(kobra);
  await vi.waitFor(() => expect(contacts(kobra.host)).toBe(1));
  expect((await call("POST", "/check", u1)).status).toBe(409);

  answers[kobra.host] = online;
  await add(kobra);
  expect(await first).toMatchObject({ kind: "failed" });
  await vi.waitFor(async () => expect((await fleet())[0]?.connection.kind).toBe("online"));
  expect(contacts(kobra.host)).toBe(2);
});

test("a check ends when the page that asked for it is gone", async () => {
  answers[kobra.host] = [];
  await app.listen({ host: "127.0.0.1", port: 0 });
  const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/setup/check`;
  const page = new AbortController();
  const asked = fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(kobra),
    signal: page.signal,
  }).catch(() => "left");
  await vi.waitFor(() => expect(contacts(kobra.host)).toBe(1));
  page.abort();
  expect(await asked).toBe("left");
  await vi.waitFor(() => expect(lines.at(-1)?.open).toBe(false), { timeout: 1_000, interval: 10 });
  expect(await check(u1)).toMatchObject({ kind: "ok" });
});

test("a form on another site cannot post", async () => {
  const body = JSON.stringify(u1);
  for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"]) {
    const response = await call("POST", "/printers", body, { "content-type": type });
    expect(response.status).toBe(415);
    ProblemResponse.parse(response.json());
  }
  const foreign = await call("POST", "/printers", u1, { origin: "https://evil.example" });
  expect(foreign.status).toBe(403);
  expect((await setup()).example).toBe(true);
});

test("a DELETE that names JSON but sends no body still works", async () => {
  await add(u1);
  expect((await call("DELETE", "/printers/left-u1", "", { "content-type": "application/json" })).status).toBe(204);
});
