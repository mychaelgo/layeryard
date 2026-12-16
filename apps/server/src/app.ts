import { existsSync } from "node:fs";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance } from "fastify";
import type { Fleet } from "./fleet.ts";

const SEND_EVERY_MS = 500;

/** How long a client may take to answer the closing handshake before it is cut off. */
const CLOSE_WITHIN_MS = 1000;

const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(:\d+)?$/i;
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

export async function buildApp({ fleet, webRoot }: { fleet: Fleet; webRoot: string }): Promise<FastifyInstance> {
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

  app.get("/api/fleet", { websocket: true }, (socket) => {
    socket.send(JSON.stringify(fleet.snapshot()));
  });

  let pending: NodeJS.Timeout | null = null;
  const stopListening = fleet.onChange(() => {
    pending ??= setTimeout(() => {
      pending = null;
      const message = JSON.stringify(fleet.snapshot());
      for (const socket of app.websocketServer.clients) {
        if (socket.readyState === socket.OPEN) socket.send(message);
      }
    }, SEND_EVERY_MS);
  });
  app.addHook("preClose", async () => {
    setTimeout(() => {
      for (const socket of app.websocketServer.clients) socket.terminate();
    }, CLOSE_WITHIN_MS).unref();
  });
  app.addHook("onClose", async () => {
    stopListening();
    if (pending) clearTimeout(pending);
  });

  if (existsSync(webRoot)) await app.register(fastifyStatic, { root: webRoot });

  return app;
}
