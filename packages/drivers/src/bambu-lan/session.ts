import type { ConfigFor } from "@layeryard/core";
import type { DriverEvent } from "../driver.ts";
import { parseJsonObject } from "../shared/loose.ts";
import { type Ended, type Session, incomplete, networkReason, reportEmitter } from "../shared/reconnect.ts";
import { openReadOnlyMqtt } from "../shared/read-only-mqtt.ts";
import { missingFrom, toReport } from "./report.ts";
import { bambuRequests, reportTopic } from "./requests.ts";
import { emptyState, mergeMessage } from "./state.ts";

export type Timing = { port: number; connectMs: number; answerMs: number; quietMs: number; reportEveryMs: number };

export const bambuSession =
  (config: ConfigFor<"bambu-lan">, timing: Timing, emit: (event: DriverEvent) => void): Session =>
  async ({ signal, online }) => {
    const { host, serial, accessCode } = config;
    const reports = reportEmitter(emit, timing.reportEveryMs);
    let state = emptyState;
    let heard = false;
    let timer: NodeJS.Timeout | undefined;

    const after = (ms: number, act: () => void) => {
      clearTimeout(timer);
      timer = setTimeout(act, ms);
    };

    const link = openReadOnlyMqtt({
      target: { host, port: timing.port },
      login: { username: "bblp", password: accessCode, keepalive: 30 },
      connectMs: timing.connectMs,
      listenTo: reportTopic(serial),
      requests: bambuRequests(serial),
      onReady: () => {
        link.ask("version");
        link.ask("status");
        // The printer lets a client in under any serial, and then stays silent if it is the wrong one.
        after(timing.answerMs, () =>
          link.end(
            heard
              ? incomplete(missingFrom(state))
              : {
                  reason: `${host} accepted the access code but sent no status. Check the serial number in the config against the one on the printer's screen.`,
                  retry: "later",
                },
          ),
        );
      },
      onMessage: (_topic, text) => {
        const message = parseJsonObject(text);
        heard ||= message !== null;
        const next = message && mergeMessage(state, message);
        if (!next) return;
        state = next;
        const report = toReport(state);
        if (!report) return;
        online();
        reports.push(report);
        after(timing.quietMs, askAgain);
      },
      explain: (error) => explain(error, { host, port: timing.port }),
      dropped: { reason: "The printer closed the connection. LayerYard keeps trying.", retry: "soon" },
    });

    const askAgain = () => {
      link.ask("status");
      after(timing.answerMs, () => link.end({ reason: networkReason(null, hint(host, timing.port)), retry: "soon" }));
    };

    const abort = () => link.end({ reason: "Stopped", retry: "soon" });
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();

    const ended = await link.closed;
    signal.removeEventListener("abort", abort);
    clearTimeout(timer);
    reports.stop();
    return ended;
  };

const hint = (host: string, port: number) => ({
  host,
  port,
  portHint:
    "Check that this is the Bambu printer's address. If it is, the printer's local connection is closed. Look at the LAN settings on its screen.",
});

function explain(error: { code?: unknown }, { host, port }: { host: string; port: number }): Ended {
  if (error.code === 4 || error.code === 5) {
    return {
      reason:
        "The printer refused the access code. Read it again from the printer's screen, because it changes whenever LAN Only or Developer Mode is switched, and put it in accessCode in the config.",
      retry: "later",
    };
  }
  if (typeof error.code === "number") {
    return {
      reason: "The printer turned LayerYard away. It may have too many connections. Close other programs that use it.",
      retry: "later",
    };
  }
  return { reason: networkReason(error, hint(host, port)), retry: "soon" };
}
