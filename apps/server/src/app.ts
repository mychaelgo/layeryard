import { existsSync } from "node:fs";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance } from "fastify";
import type { Fleet } from "./fleet.ts";
import { setupRoutes } from "./setup-routes.ts";
import type { Setup } from "./setup.ts";

const SEND_EVERY_MS = 500;

/** The page treats silence as a lost connection, so it must hear something at least every 15 seconds. */
const HEARTBEAT_MS = 10_000;

/** How long a client may take to answer the closing handshake before it is cut off. */
const CLOSE_WITHIN_MS = 1000;

const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(:\d+)?$/i;
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

export async function buildApp(args: {
  fleet: Fleet;
  setup: Setup;
  webRoot: string;
  heartbeatMs?: number;
}): Promise<FastifyInstance> {
  const { fleet, setup, webRoot, heartbeatMs = HEARTBEAT_MS } = args;
  const app = Fastify({ logger: { level: "warn" } });

  // Comes before the check below. The plugin only closes a refused upgrade it has already seen.
  await app.register(websocket);

  // There is no login, and any web page can open a WebSocket to this computer.
  // The Host check also stops a foreign domain that resolves to 127.0.0.1.
  app.addHook("onRequest", async (request, reply) => {
    const { host, origin } = request.headers;
    if (!LOCAL_HOST.test(host ?? "") || (origin !== undefined && !LOCAL_ORIGIN.test(origin))) {
      return reply.code(403).send({ error: "LayerYard only answers requests from this computer" });
    }
  });

  app.get("/api/printers", async () => fleet.snapshot());

  setupRoutes(app, setup);

  const silent = new WeakSet<object>();
  app.get("/api/fleet", { websocket: true }, (socket) => {
    const heard = () => silent.delete(socket);
    socket.on("pong", heard);
    socket.on("message", heard);
    socket.send(JSON.stringify(fleet.snapshot()));
  });

  const sendToAll = () => {
    const message = JSON.stringify(fleet.snapshot());
    for (const socket of app.websocketServer.clients) {
      if (socket.readyState === socket.OPEN) socket.send(message);
    }
  };
  let pending: NodeJS.Timeout | null = null;
  const stopListening = fleet.onChange(() => {
    pending ??= setTimeout(() => {
      pending = null;
      sendToAll();
    }, SEND_EVERY_MS);
  });
  const heartbeat = setInterval(() => {
    for (const socket of app.websocketServer.clients) {
      // A computer that went to sleep or left the network never closes its socket.
      if (silent.has(socket)) socket.terminate();
      else if (socket.readyState === socket.OPEN) {
        silent.add(socket);
        socket.ping();
      }
    }
    sendToAll();
  }, heartbeatMs);
  app.addHook("preClose", async () => {
    setTimeout(() => {
      for (const socket of app.websocketServer.clients) socket.terminate();
    }, CLOSE_WITHIN_MS).unref();
  });
  app.addHook("onClose", async () => {
    stopListening();
    clearInterval(heartbeat);
    if (pending) clearTimeout(pending);
  });

  if (existsSync(webRoot)) await app.register(fastifyStatic, { root: webRoot });

  return app;
}
