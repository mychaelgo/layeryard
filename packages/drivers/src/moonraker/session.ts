import { WebSocket } from "ws";
import { z } from "zod";
import type { ConfigFor } from "@layeryard/core";
import type { DriverEvent } from "../driver.ts";
import { JsonObject, looseText, parseJsonObject } from "../shared/loose.ts";
import { type Ended, type Session, inUrl, incomplete, networkReason, reportEmitter, unreadable } from "../shared/reconnect.ts";
import { type KlipperState, isKlipperReady, mergeStatus, missingFrom, toReport } from "./report.ts";
import { type MoonrakerRequest, encodeRequest, subscriptionFor } from "./requests.ts";

export type Timing = { answerMs: number; pingMs: number; reportEveryMs: number };

class Refused extends Error {}

const Info = z.object({ state: looseText, software_version: looseText });
const ObjectList = z.object({ objects: z.array(z.string()) });
const Subscribed = z.object({ status: JsonObject });

const needsKey = (hasKey: boolean): Ended => ({
  reason: hasKey
    ? "Moonraker refused the API key. Copy it again from the printer's web page into apiKey in the config."
    : "Moonraker wants an API key. Copy it from the printer's web page into apiKey in the config.",
  retry: "later",
});

const firmwareDown: Ended = {
  reason: "The printer answers, but its firmware (Klipper) is not running. Look at its screen, then restart it.",
  retry: "soon",
};

export const moonrakerSession =
  (config: ConfigFor<"moonraker">, timing: Timing, emit: (event: DriverEvent) => void): Session =>
  ({ signal, online }) =>
    new Promise((resolve) => {
      const reports = reportEmitter(emit, timing.reportEveryMs);
      const waiting = new Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void }>();
      let lastId = 0;
      let state: KlipperState = {};
      let firmware: string | null = null;
      let ended: Ended | null = null;
      let heard = true;

      const socket = new WebSocket(`ws://${inUrl(config.host)}:${config.port}/websocket`, {
        handshakeTimeout: timing.answerMs,
        maxPayload: 8 * 1024 * 1024,
      });

      const end = (why: Ended) => {
        ended ??= why;
        socket.terminate();
      };
      const abort = () => end({ reason: "Stopped", retry: "soon" });

      let answerTimer: NodeJS.Timeout | undefined;
      const pingTimer = setInterval(() => {
        if (socket.readyState !== WebSocket.OPEN) return;
        if (!heard) return end({ reason: networkReason(null, target), retry: "soon" });
        heard = false;
        socket.ping();
      }, timing.pingMs);

      const target = {
        host: config.host,
        port: config.port,
        portHint: "Check the port in the config, and that the address belongs to this printer.",
      };

      // The only place this driver writes to the socket.
      const ask = (request: MoonrakerRequest) =>
        new Promise<unknown>((resolve, reject) => {
          lastId += 1;
          waiting.set(lastId, { resolve, reject });
          socket.send(encodeRequest(request, lastId));
        });

      const follow = async () => {
        const info = Info.parse(await ask({ method: "printer.info" }));
        firmware = info.software_version === "?" ? null : info.software_version;
        if (info.state === "startup") {
          return end({ reason: "The printer is still starting up. LayerYard keeps trying.", retry: "soon" });
        }
        const { objects } = ObjectList.parse(await ask({ method: "printer.objects.list" }));
        const wanted = subscriptionFor(objects);
        const { status } = Subscribed.parse(
          await ask({ method: "printer.objects.subscribe", params: { objects: wanted } }),
        );
        state = mergeStatus({}, status);
        const report = toReport(state, firmware);
        if (!report) return end(isKlipperReady(state) ? incomplete(missingFrom(state)) : firmwareDown);
        clearTimeout(answerTimer);
        online();
        reports.push(report);
      };

      const start = async () => {
        await ask({
          method: "server.connection.identify",
          params: {
            client_name: "LayerYard",
            version: "0.0.0",
            type: "other",
            url: "http://localhost",
            ...(config.apiKey ? { api_key: config.apiKey } : {}),
          },
        });
        await follow();
      };

      const failed = (error: unknown) => {
        if (!(error instanceof Refused)) {
          return end({
            reason: `${config.host} answered, but not the way Moonraker does. Check the address and port in the config.`,
            retry: "later",
          });
        }
        end(/unauthorized|api key/i.test(error.message) ? needsKey(Boolean(config.apiKey)) : firmwareDown);
      };

      const receive = (message: JsonObject) => {
        if (typeof message.id === "number") {
          const request = waiting.get(message.id);
          waiting.delete(message.id);
          const error = JsonObject.safeParse(message.error).data;
          if (error) request?.reject(new Refused(looseText.parse(error.message) ?? ""));
          else request?.resolve(message.result);
          return;
        }
        switch (message.method) {
          case "notify_status_update": {
            if (!Array.isArray(message.params) || Object.keys(state).length === 0) return;
            state = mergeStatus(state, message.params[0]);
            const report = toReport(state, firmware);
            if (report) reports.push(report);
            return;
          }
          case "notify_klippy_ready":
            follow().catch(failed);
            return;
          case "notify_klippy_disconnected":
            return end(firmwareDown);
        }
      };

      socket.on("open", () => {
        answerTimer = setTimeout(
          () =>
            end({
              reason: `${config.host} accepted the connection but Moonraker did not answer. Restart the printer.`,
              retry: "soon",
            }),
          timing.answerMs,
        );
        start().catch(failed);
      });
      socket.on("pong", () => (heard = true));
      socket.on("message", (data) => {
        heard = true;
        const message = parseJsonObject(data.toString());
        if (!message || ended) return;
        try {
          receive(message);
        } catch {
          end(unreadable);
        }
      });
      socket.on("unexpected-response", (_request, response) => {
        end(
          response.statusCode === 401 || response.statusCode === 403
            ? needsKey(Boolean(config.apiKey))
            : {
                reason: `Something answers at ${config.host}, but it is not Moonraker. Check the address and port in the config.`,
                retry: "later",
              },
        );
      });
      socket.on("error", (error) => {
        ended ??= { reason: networkReason(error, target), retry: "soon" };
      });
      socket.on("close", () => {
        clearTimeout(answerTimer);
        clearInterval(pingTimer);
        reports.stop();
        signal.removeEventListener("abort", abort);
        resolve(ended ?? { reason: "The printer closed the connection. LayerYard keeps trying.", retry: "soon" });
      });

      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    });
