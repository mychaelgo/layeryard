import { randomUUID } from "node:crypto";
import type { ReadRequest } from "../shared/read-only-mqtt.ts";

/**
 * The two web calls that come before MQTT. `/info` only reads.
 *
 * `/ctrl` is the one call with an effect. It asks the printer to hand out the name and password for its own MQTT
 * connection, and it may count against the printer's limit on connected programs. FarolPrint's notes on a Kobra 4 say
 * the same login comes back every time and that a program already connected stays connected. No printer setting
 * changes. LayerYard keeps the answer and asks again only when the login is refused.
 */
export const WEB_CALLS = {
  info: { method: "GET", path: "/info" },
  login: { method: "POST", path: "/ctrl" },
} as const;

/**
 * Everything this driver can publish. All three ask the printer to repeat what it already knows.
 * Port 18088 is left alone on purpose, because any request to it turns on the Kobra X camera light.
 */
export const kobraRequests = ({ modeId, deviceId }: { modeId: string; deviceId: string }) => {
  const read = (type: string, action: string): ReadRequest => ({
    topic: `anycubic/anycubicCloud/v1/slicer/printer/${modeId}/${deviceId}/${type}`,
    body: () => ({ type, action, msgid: randomUUID(), timestamp: Date.now(), data: null }),
  });
  return {
    info: read("info", "query"),
    print: read("print", "query"),
    spools: read("multiColorBox", "getInfo"),
  };
};

export const reportTopics = ({ modeId, deviceId }: { modeId: string; deviceId: string }): string =>
  `anycubic/anycubicCloud/v1/printer/public/${modeId}/${deviceId}/#`;

/** The kind of report a topic carries, or null for the answers to other programs' commands. */
export const reportKind = (topic: string): string | null => /\/([^/]+)\/report$/.exec(topic)?.[1] ?? null;
