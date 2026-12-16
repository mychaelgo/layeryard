import type { ConfigFor } from "@layeryard/core";
import { openReadOnlyMqtt } from "../shared/read-only-mqtt.ts";
import type { DriverEvent } from "../driver.ts";
import { parseJsonObject } from "../shared/loose.ts";
import { type Ended, type Session, incomplete, networkReason, reportEmitter } from "../shared/reconnect.ts";
import { HandshakeFailed, type KobraLogin, fetchLogin, portHint, printerCiphers } from "./handshake.ts";
import { missingFrom, toReport } from "./report.ts";
import { kobraRequests, reportKind, reportTopics } from "./requests.ts";
import { emptyState, mergeReport } from "./state.ts";

export type Timing = {
  webPort: number;
  mqttPort: number;
  connectMs: number;
  answerMs: number;
  quietMs: number;
  reportEveryMs: number;
};

/** The Kobra takes one program at a time, so every refusal waits the long delay and never races the other program. */
const taken: Ended = {
  reason:
    "Another program is using the printer, and a Kobra accepts only one at a time. Close Anycubic Slicer Next or any other program connected to it, and LayerYard itself if it already runs elsewhere. It tries again now and then.",
  retry: "later",
};

const dropped: Ended = {
  reason:
    "The printer closed the connection. It may have been switched off, or another program took the one place a Kobra has. LayerYard tries again now and then.",
  retry: "later",
};

const silent: Ended = {
  reason: "The printer let LayerYard in but sent no status. Restart the printer if this stays.",
  retry: "later",
};

const loginRefused: Ended = {
  reason: "The printer refused the login it gave LayerYard. LayerYard asks for a new one next time. Restart the printer if this stays.",
  retry: "later",
};

export function kobraSession(
  config: ConfigFor<"kobra-lan">,
  timing: Timing,
  emit: (event: DriverEvent) => void,
): Session {
  const { host } = config;
  let login: KobraLogin | null = null;

  return async ({ signal, online }) => {
    try {
      login ??= await fetchLogin({ host, port: timing.webPort, timeoutMs: timing.connectMs, signal });
    } catch (error) {
      if (error instanceof HandshakeFailed) return error.ended;
      throw error;
    }

    const reports = reportEmitter(emit, timing.reportEveryMs);
    let state = emptyState;
    let heard = false;
    let reported = false;
    let timer: NodeJS.Timeout | undefined;
    const after = (ms: number, act: () => void) => {
      clearTimeout(timer);
      timer = setTimeout(act, ms);
    };

    const link = openReadOnlyMqtt({
      target: { host, port: timing.mqttPort },
      login: { username: login.username, password: login.password, keepalive: 60 },
      tls: { ciphers: printerCiphers, ...login.certificate },
      connectMs: timing.connectMs,
      listenTo: reportTopics(login),
      requests: kobraRequests(login),
      onReady: () => {
        link.ask("info");
        link.ask("print");
        link.ask("spools");
        after(timing.answerMs, () => link.end(heard ? incomplete(missingFrom(state)) : silent));
      },
      onMessage: (topic, text) => {
        if (reported) after(timing.quietMs, askAgain);
        const kind = reportKind(topic);
        const report = kind && parseJsonObject(text);
        heard ||= Boolean(report);
        const next = kind && report && mergeReport(state, kind, report);
        if (!next) return;
        state = next;
        const made = toReport(state);
        if (!made) return;
        if (!reported) after(timing.quietMs, askAgain);
        reported = true;
        online();
        reports.push(made);
      },
      explain: (error) => {
        if (error.code === 4 || error.code === 5) {
          login = null;
          return loginRefused;
        }
        if (typeof error.code === "number") return taken;
        return { reason: networkReason(error, { host, port: timing.mqttPort, portHint }), retry: "soon" };
      },
      dropped,
    });

    const askAgain = () => {
      link.ask("info");
      link.ask("spools");
      after(timing.answerMs, () => link.end(silent));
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
}
