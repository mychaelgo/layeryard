// A small MQTT broker over TLS for the Bambu and Kobra tests. Its certificate is self-signed, like the printers' own.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TLSSocket, createServer } from "node:tls";
import { type Packet, generate, parser } from "mqtt-packet";

/** Made fresh for each run, so no private key is ever stored in the repository. Needs the `openssl` command. */
function makeCertificate(): { key: Buffer; cert: Buffer } {
  const folder = mkdtempSync(join(tmpdir(), "layeryard-tls-"));
  try {
    const key = join(folder, "key.pem");
    const cert = join(folder, "cert.pem");
    const options = ["-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=layeryard-test"];
    execFileSync("openssl", ["req", "-x509", ...options, "-keyout", key, "-out", cert], { stdio: "pipe" });
    return { key: readFileSync(key), cert: readFileSync(cert) };
  } finally {
    rmSync(folder, { recursive: true });
  }
}
export const { key: testKey, cert: testCert } = makeCertificate();

export type FakeBroker = {
  port: number;
  /** Every packet any client sent, in order. */
  received: Packet[];
  published: () => { topic: string; body: unknown }[];
  /** When each client asked to log in. */
  logins: number[];
  openSockets: () => number;
  send: (topic: string, body: object | string) => void;
  dropClients: () => void;
  close: () => Promise<void>;
};

/** `login` returns the MQTT 3.1.1 answer: 0 lets the client in, 3 is unavailable, 5 is not authorised. */
export async function startFakeBroker(options: {
  login: (user: { username: string; password: string }) => number;
  onPublish?: (message: { topic: string; body: unknown }, broker: FakeBroker) => void;
  port?: number;
}): Promise<FakeBroker> {
  const received: Packet[] = [];
  const logins: number[] = [];
  const sockets = new Map<TLSSocket, string[]>();

  const server = createServer({ key: testKey, cert: testCert, requestCert: true, rejectUnauthorized: false }, (socket) => {
    sockets.set(socket, []);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    const packets = parser({ protocolVersion: 4 });
    socket.on("data", (data: Buffer) => packets.parse(data));
    packets.on("packet", (packet) => {
      received.push(packet);
      switch (packet.cmd) {
        case "connect": {
          logins.push(Date.now());
          const returnCode = options.login({ username: packet.username ?? "", password: String(packet.password ?? "") });
          socket.write(generate({ cmd: "connack", returnCode, sessionPresent: false }));
          if (returnCode !== 0) socket.end();
          return;
        }
        case "subscribe":
          sockets.get(socket)?.push(...packet.subscriptions.map((subscription) => subscription.topic));
          socket.write(generate({ cmd: "suback", messageId: packet.messageId ?? 0, granted: [0] }));
          return;
        case "publish":
          options.onPublish?.(readPublish(packet.topic, packet.payload), broker);
          return;
        case "pingreq":
          socket.write(generate({ cmd: "pingresp" }));
      }
    });
  });

  const readPublish = (topic: string, payload: string | Buffer) => ({ topic, body: JSON.parse(payload.toString()) });

  await new Promise<void>((resolve) => server.listen(options.port ?? 0, "127.0.0.1", resolve));
  const broker: FakeBroker = {
    port: (server.address() as AddressInfo).port,
    received,
    published: () =>
      received.flatMap((packet) => (packet.cmd === "publish" ? [readPublish(packet.topic, packet.payload)] : [])),
    logins,
    openSockets: () => sockets.size,
    send: (topic, body) => {
      const payload = typeof body === "string" ? body : JSON.stringify(body);
      for (const [socket, filters] of sockets) {
        if (!filters.some((filter) => filter === topic || (filter.endsWith("#") && topic.startsWith(filter.slice(0, -1))))) {
          continue;
        }
        socket.write(generate({ cmd: "publish", topic, payload, qos: 0, dup: false, retain: false }));
      }
    },
    dropClients: () => sockets.forEach((_filters, socket) => socket.destroy()),
    close: async () => {
      broker.dropClients();
      await new Promise((resolve) => server.close(resolve));
    },
  };
  return broker;
}
