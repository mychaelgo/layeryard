import type { SetupResponse } from "@layeryard/core";
import { useCallback, useEffect, useState } from "react";
import type { SetupApi } from "./setup.ts";

export type Setup = { known: SetupResponse | null; problem: string | null; reload: () => void };

/**
 * Reads the configured printers, and again whenever `fleet` changes, such as after an addition on another screen.
 * `fleet` is null while the server is not heard, and then it waits.
 */
export function useSetup(api: SetupApi, fleet: string | null): Setup {
  const [known, setKnown] = useState<SetupResponse | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (fleet === null) return;
    const stop = new AbortController();
    void api.read(stop.signal).then((answer) => {
      if (stop.signal.aborted) return;
      if (answer.ok) setKnown(answer.value);
      setProblem(answer.ok ? null : answer.problem.error);
    });
    return () => stop.abort();
  }, [api, fleet, round]);

  return { known, problem, reload: useCallback(() => setRound((count) => count + 1), []) };
}
