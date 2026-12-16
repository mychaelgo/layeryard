import type { ConfigFor } from "@layeryard/core";
import type { Watch } from "./driver.ts";
import { type Timing, kobraSession } from "./kobra-lan/session.ts";
import { type Backoff, defaultBackoff, keepConnected } from "./shared/reconnect.ts";

/** Tests pass local ports and short delays. */
export const kobraLanWatcher =
  (timing: Timing, backoff: Backoff): Watch<ConfigFor<"kobra-lan">> =>
  ({ config, signal, emit }) =>
    keepConnected({ host: config.host, signal, emit, backoff, session: kobraSession(config, timing, emit) });

export const watchKobraLan = kobraLanWatcher(
  { webPort: 18910, mqttPort: 9883, connectMs: 10_000, answerMs: 10_000, quietMs: 60_000, reportEveryMs: 1_000 },
  defaultBackoff,
);
