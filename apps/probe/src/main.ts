import { fileURLToPath } from "node:url";
import { watchPrinter } from "@layeryard/drivers";
import { ConfigError, readConfig } from "./config.ts";
import { probe } from "./probe.ts";

const stop = new AbortController();
process.once("SIGINT", () => stop.abort());

try {
  const config = await readConfig(fileURLToPath(new URL("../../..", import.meta.url)), process.env);
  const ok = await probe({
    config,
    printerId: process.argv[2] ?? null,
    watch: watchPrinter,
    print: (line) => console.log(line),
    signal: stop.signal,
    limitMs: 20_000,
    settleMs: 2_000,
  });
  process.exitCode = ok ? 0 : 1;
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
