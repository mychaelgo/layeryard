import type { ConfigFor } from "@layeryard/core";
import type { Watch } from "./driver.ts";

export const watchMoonraker: Watch<ConfigFor<"moonraker">> = async ({ emit }) => {
  emit({
    kind: "connection",
    connection: { kind: "offline", since: new Date().toISOString(), reason: "The moonraker driver is not written yet" },
  });
};
