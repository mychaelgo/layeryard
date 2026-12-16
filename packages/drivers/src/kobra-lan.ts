import type { ConfigFor } from "@layeryard/core";
import type { Watch } from "./driver.ts";

export const watchKobraLan: Watch<ConfigFor<"kobra-lan">> = async ({ emit }) => {
  emit({
    kind: "connection",
    connection: { kind: "offline", since: new Date().toISOString(), reason: "The kobra-lan driver is not written yet" },
  });
};
