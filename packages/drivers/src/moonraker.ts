import type { ConfigFor } from "@layeryard/core";
import type { Watch } from "./driver.ts";
import { type Backoff, defaultBackoff, keepConnected } from "./shared/reconnect.ts";
import { type Timing, moonrakerSession } from "./moonraker/session.ts";

/** Tests pass short delays. */
export const moonrakerWatcher =
  (timing: Timing, backoff: Backoff): Watch<ConfigFor<"moonraker">> =>
  ({ config, signal, emit }) =>
    keepConnected({ host: config.host, signal, emit, backoff, session: moonrakerSession(config, timing, emit) });

export const watchMoonraker = moonrakerWatcher({ answerMs: 10_000, pingMs: 15_000, reportEveryMs: 1_000 }, defaultBackoff);
