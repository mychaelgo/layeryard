import type { ConfigFor } from "@layeryard/core";
import type { Watch } from "./driver.ts";

export const watchBambuLan: Watch<ConfigFor<"bambu-lan">> = async ({ emit }) => {
  emit({
    kind: "connection",
    connection: { kind: "offline", since: new Date().toISOString(), reason: "The bambu-lan driver is not written yet" },
  });
};
