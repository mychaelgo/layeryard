// Used by the Bambu and Kobra drivers.
import { randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { type ConnectionOptions, connect as connectTls } from "node:tls";
import { MqttClient } from "mqtt";
import { type Ended, unreadable } from "./reconnect.ts";

/** One message a driver may publish. The text is built when it is sent, because some carry a time or a fresh id. */
export type ReadRequest = { topic: string; body: () => object };

export type ReadOnlyMqtt<Name extends string> = {
  ask: (name: Name) => void;
  /** The first reason given wins. */
  end: (why: Ended) => void;
  /** Settles once the connection is closed. */
  closed: Promise<Ended>;
};

/**
 * An MQTT connection that can listen to one topic and publish the entries of `requests`, and nothing else.
 * The client itself never leaves this function.
 */
export function openReadOnlyMqtt<Name extends string>(args: {
  target: { host: string; port: number };
  login: { username: string; password: string; keepalive: number };
  tls?: Pick<ConnectionOptions, "cert" | "key" | "ciphers">;
  connectMs: number;
  listenTo: string;
  requests: Record<Name, ReadRequest>;
  onReady: () => void;
  onMessage: (topic: string, text: string) => void;
  explain: (error: Error & { code?: unknown }) => Ended;
  /** What to say when the printer hangs up without giving a reason. */
  dropped: Ended;
}): ReadOnlyMqtt<Name> {
  const { target, login, tls, connectMs, listenTo, requests, onReady, onMessage, explain, dropped } = args;
  let ended: Ended | null = null;

  const openSocket = () =>
    connectTls({
      ...tls,
      ...target,
      ...(isIP(target.host) === 0 ? { servername: target.host } : {}),
      minVersion: "TLSv1.2",
      // These printers sign their own certificates, so there is no authority to check them against. This covers this
      // one connection. It means LayerYard trusts whatever answers at the configured address on the local network.
      rejectUnauthorized: false,
    });

  const client = new MqttClient(openSocket, {
    ...login,
    protocolVersion: 4,
    clientId: `layeryard-${randomBytes(6).toString("hex")}`,
    connectTimeout: connectMs,
    // The driver's own loop decides when to try again.
    reconnectPeriod: 0,
    resubscribe: false,
  });

  const closed = new Promise<Ended>((resolve) => {
    client.on("close", () => {
      ended ??= dropped;
      client.end(true, {}, () => ended && resolve(ended));
    });
  });
  const end = (why: Ended) => {
    ended ??= why;
    client.end(true);
  };

  client.on("error", (error) => end(explain(error)));
  client.on("message", (topic, payload) => {
    if (ended) return;
    try {
      onMessage(topic, payload.toString("utf8"));
    } catch {
      end(unreadable);
    }
  });
  client.on("connect", () => {
    if (ended) return;
    client.subscribe(listenTo, { qos: 0 }, (error, granted) => {
      if (ended) return;
      if (error || granted?.some((grant) => grant.qos > 2)) {
        end({ reason: "The printer let LayerYard in but would not share its status.", retry: "later" });
      } else onReady();
    });
  });

  return {
    ask: (name) => {
      const request = Object.hasOwn(requests, name) ? requests[name] : undefined;
      if (!request) throw new Error(`LayerYard only reads, so it does not send ${name}`);
      if (!ended) client.publish(request.topic, JSON.stringify(request.body()), { qos: 0 });
    },
    end,
    closed,
  };
}
