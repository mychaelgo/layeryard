import type { PrinterConfig } from "@layeryard/core";
import { watchBambuLan } from "./bambu-lan.ts";
import type { DriverEvent } from "./driver.ts";
import { watchKobraLan } from "./kobra-lan.ts";
import { watchMoonraker } from "./moonraker.ts";
import { watchSimulated } from "./simulated.ts";

export type { DriverEvent, Watch } from "./driver.ts";

/** Adding a brand means one config variant, one driver file and one case here. */
export function watchPrinter(args: {
  config: PrinterConfig;
  signal: AbortSignal;
  emit: (event: DriverEvent) => void;
}): Promise<void> {
  const { config, ...rest } = args;
  switch (config.driver) {
    case "simulated":
      return watchSimulated({ config, ...rest });
    case "moonraker":
      return watchMoonraker({ config, ...rest });
    case "bambu-lan":
      return watchBambuLan({ config, ...rest });
    case "kobra-lan":
      return watchKobraLan({ config, ...rest });
    default: {
      const _exhaustive: never = config;
      return _exhaustive;
    }
  }
}
