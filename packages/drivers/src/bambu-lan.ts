import type { ConfigFor } from "@layeryard/core";
import { type Timing, bambuSession } from "./bambu-lan/session.ts";
import type { Watch } from "./driver.ts";
import { type Backoff, defaultBackoff, keepConnected } from "./shared/reconnect.ts";

/** Tests pass a local port and short delays. */
export const bambuLanWatcher =
  (timing: Timing, backoff: Backoff): Watch<ConfigFor<"bambu-lan">> =>
  ({ config, signal, emit }) =>
    keepConnected({ host: config.host, signal, emit, backoff, session: bambuSession(config, timing, emit) });

export const watchBambuLan = bambuLanWatcher(
  { port: 8883, connectMs: 10_000, answerMs: 10_000, quietMs: 60_000, reportEveryMs: 1_000 },
  defaultBackoff,
);
