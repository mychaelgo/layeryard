import type { ConfigFor } from "@layeryard/core";
import type { Watch } from "./driver.ts";
import { machines } from "./simulated/machines.ts";
import { report, start, step } from "./simulated/simulation.ts";

const TICK_MS = 1000;

export const watchSimulated: Watch<ConfigFor<"simulated">> = ({ config, signal, emit }) =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();

    const machine = machines[config.model];
    let state = start(machine);
    let steppedAt = performance.now();

    emit({ kind: "connection", connection: { kind: "online" } });
    emit({ kind: "report", report: report(machine, state) });

    const timer = setInterval(() => {
      const now = performance.now();
      state = step(machine, state, now - steppedAt);
      steppedAt = now;
      emit({ kind: "report", report: report(machine, state) });
    }, TICK_MS);

    signal.addEventListener(
      "abort",
      () => {
        clearInterval(timer);
        resolve();
      },
      { once: true },
    );
  });
