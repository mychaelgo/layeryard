import type { AddressInfo } from "node:net";
import { type WebSocket, WebSocketServer } from "ws";

export type FakeMoonraker = {
  port: number;
  /** Every message any client sent, in order. */
  received: { method: string; params?: unknown }[];
  connections: () => number;
  update: (status: object) => void;
  notify: (method: string) => void;
  dropClients: () => void;
  close: () => Promise<void>;
};

/** Answers the way Moonraker does, from `status`. It listens on this machine only. */
export async function startFakeMoonraker(options: {
  status: Record<string, object>;
  klipper?: "ready" | "startup" | "missing";
  apiKey?: string;
  refuseUpgrade?: number;
  port?: number;
}): Promise<FakeMoonraker> {
  const received: FakeMoonraker["received"] = [];
  const clients = new Set<WebSocket>();
  let connections = 0;

  const server = new WebSocketServer({
    host: "127.0.0.1",
    port: options.port ?? 0,
    path: "/websocket",
    verifyClient: (_info, accept) => {
      connections += 1;
      accept(options.refuseUpgrade === undefined, options.refuseUpgrade);
    },
  });

  server.on("connection", (client) => {
    clients.add(client);
    let known = options.apiKey === undefined;
    client.on("close", () => clients.delete(client));
    client.on("message", (data) => {
      const { id, method, params } = JSON.parse(data.toString());
      received.push({ method, params });
      const answer = (result: unknown) => client.send(JSON.stringify({ jsonrpc: "2.0", id, result }));
      const refuse = (code: number, message: string) =>
        client.send(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }));

      if (method === "server.connection.identify") {
        if (params.api_key !== undefined && params.api_key === options.apiKey) known = true;
        else if (!known) return refuse(-32602, "Unauthorized");
        return answer({ connection_id: 1 });
      }
      if (!known) return refuse(-32602, "Unauthorized");
      if (options.klipper === "missing") return refuse(503, "Klippy Host not connected");
      if (method === "printer.info") {
        return answer({ state: options.klipper ?? "ready", state_message: "", software_version: "1.2.3-test" });
      }
      if (method === "printer.objects.list") return answer({ objects: Object.keys(options.status) });
      if (method === "printer.objects.subscribe") {
        const wanted = Object.entries<string[] | null>(params.objects);
        const status = Object.fromEntries(
          wanted.map(([name, fields]) => {
            const object: Record<string, unknown> = { ...options.status[name] };
            return [name, fields ? Object.fromEntries(fields.map((field) => [field, object[field] ?? null])) : object];
          }),
        );
        return answer({ eventtime: 1, status });
      }
      refuse(-32601, "Method not found");
    });
  });
  await new Promise((resolve) => server.once("listening", resolve));

  const broadcast = (message: object) => {
    for (const client of clients) client.send(JSON.stringify({ jsonrpc: "2.0", ...message }));
  };
  return {
    port: (server.address() as AddressInfo).port,
    received,
    connections: () => connections,
    update: (status) => broadcast({ method: "notify_status_update", params: [status, 2] }),
    notify: (method) => broadcast({ method }),
    dropClients: () => clients.forEach((client) => client.terminate()),
    close: async () => {
      clients.forEach((client) => client.terminate());
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
