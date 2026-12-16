import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { type AddressInfo, connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FleetMessage, PrinterConfig } from "@layeryard/core";
import type { DriverEvent } from "@layeryard/drivers";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buildApp } from "../src/app.ts";
import { ConfigFile } from "../src/config.ts";
import { Fleet } from "../src/fleet.ts";
import { Setup } from "../src/setup.ts";
import { Watches } from "../src/watches.ts";

const configs = [PrinterConfig.parse({ id: "u1", name: "U1", driver: "simulated", model: "u1" })];
const local = { host: "127.0.0.1:4170" };

let app: FastifyInstance;
let emit: (event: DriverEvent) => void;
let webRoot: string;

async function start(heartbeatMs: number) {
  const watches = new Watches(async (args) => {
    emit = args.emit;
    await new Promise(() => {});
  });
  const fleet = new Fleet(watches);
  const file = await ConfigFile.open(webRoot, {});
  app = await buildApp({ fleet, setup: new Setup({ file, fleet, watches }), webRoot, heartbeatMs });
  await app.ready();
  fleet.sync(configs);
}

beforeEach(async () => {
  webRoot = await mkdtemp(join(tmpdir(), "layeryard-web-"));
  await writeFile(join(webRoot, "index.html"), "<title>LayerYard</title>");
  await writeFile(join(webRoot, "layeryard.config.json"), JSON.stringify({ printers: [] }));
  await start(60_000);
});
afterEach(async () => {
  await app.close();
  await rm(webRoot, { recursive: true });
});

async function openSocket(headers: Record<string, string>) {
  const messages: FleetMessage[] = [];
  const socket = await app.injectWS("/api/fleet", { headers }, {
    onInit: (ws) => ws.on("message", (data) => messages.push(FleetMessage.parse(JSON.parse(String(data))))),
  });
  return { socket, messages };
}

const offline = (reason: string): DriverEvent => ({
  kind: "connection",
  connection: { kind: "offline", since: "2026-12-16T08:00:00Z", reason },
});

test("a local client gets the fleet as JSON and the web app", async () => {
  const fleet = await app.inject({ url: "/api/printers", headers: local });
  expect(FleetMessage.parse(fleet.json()).printers[0]).toMatchObject({ id: "u1", model: "Snapmaker U1" });
  const page = await app.inject({ url: "/", headers: local });
  expect(page.body).toContain("LayerYard");
});

test("a socket gets the fleet on connect, then one message for a burst of changes", async () => {
  const { messages } = await openSocket(local);
  await expect.poll(() => messages.length).toBe(1);

  for (let i = 1; i <= 20; i++) emit(offline(`change ${i}`));
  await new Promise((resolve) => setTimeout(resolve, 700));
  expect(messages).toHaveLength(2);
  expect(messages[1]?.printers[0]?.connection).toMatchObject({ reason: "change 20" });
});

test.each([
  ["no origin", {}],
  ["its own origin", { origin: "http://127.0.0.1:4170" }],
  ["the Vite dev server", { host: "localhost:5173", origin: "http://localhost:5173" }],
])("accepts a socket from %s", async (_, headers) => {
  const { socket } = await openSocket({ ...local, ...headers });
  expect(socket.readyState).toBe(socket.OPEN);
});

test.each([
  ["a foreign origin", { origin: "https://evil.example" }],
  ["an origin that starts with localhost", { origin: "http://localhost.evil.example" }],
  ["a sandboxed page", { origin: "null" }],
  ["a foreign host", { host: "evil.example:4170" }],
])("refuses %s", async (_, headers) => {
  await expect(openSocket({ ...local, ...headers })).rejects.toThrow("403");
  for (const url of ["/api/printers", "/", "/missing"]) {
    expect((await app.inject({ url, headers: { ...local, ...headers } })).statusCode).toBe(403);
  }
});

/** Sends an upgrade over a real connection and then never answers anything. */
async function silentUpgrade(origin: string) {
  await app.listen({ host: "127.0.0.1", port: 0 });
  const socket = connect((app.server.address() as AddressInfo).port, "127.0.0.1");
  const closed = new Promise<void>((resolve) => socket.once("close", () => resolve()));
  const answer = new Promise<string>((resolve) => socket.once("data", (data) => resolve(String(data).slice(9, 12))));
  socket.write(
    [
      "GET /api/fleet HTTP/1.1",
      "Host: 127.0.0.1",
      `Origin: ${origin}`,
      "Connection: Upgrade",
      "Upgrade: websocket",
      "Sec-WebSocket-Version: 13",
      `Sec-WebSocket-Key: ${randomBytes(16).toString("base64")}`,
      "\r\n",
    ].join("\r\n"),
  );
  return { status: await answer, closed };
}

test("a refused upgrade does not keep its connection open", async () => {
  const { status, closed } = await silentUpgrade("https://evil.example");
  expect(status).toBe("403");
  await closed;
});

test("a client that ignores the closing handshake cannot hold up shutdown", async () => {
  const { status, closed } = await silentUpgrade("http://127.0.0.1");
  expect(status).toBe("101");
  await app.close();
  await closed;
});

test("a quiet fleet is still sent again and again, and a client that answers pings stays", async () => {
  await app.close();
  await start(50);
  await app.listen({ host: "127.0.0.1", port: 0 });
  // A real client, because an injected one never answers a ping.
  const socket = new WebSocket(`ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/fleet`);
  const messages: unknown[] = [];
  socket.addEventListener("message", ({ data }) => messages.push(data));
  await vi.waitFor(() => expect(messages.length).toBeGreaterThan(6));
  expect(socket.readyState).toBe(WebSocket.OPEN);
  expect(messages.at(-1)).toEqual(messages[0]);
  socket.close();
});

test("a client that stops answering is dropped", async () => {
  await app.close();
  await start(50);
  const { status, closed } = await silentUpgrade("http://127.0.0.1");
  expect(status).toBe("101");
  await closed;
  await vi.waitFor(() => expect(app.websocketServer.clients.size).toBe(0));
});
