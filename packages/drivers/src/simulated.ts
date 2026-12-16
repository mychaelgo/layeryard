import type { ConfigFor } from "@layeryard/core";
import type { Watch } from "./driver.ts";

export const watchSimulated: Watch<ConfigFor<"simulated">> = async ({ emit }) => {
  emit({
    kind: "connection",
    connection: { kind: "offline", since: new Date().toISOString(), reason: "The simulated driver is not written yet" },
  });
};
