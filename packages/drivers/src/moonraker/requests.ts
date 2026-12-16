/**
 * Everything this driver can send. Each one reads, or tells Moonraker who is listening.
 * `server.connection.identify` adds LayerYard to Moonraker's list of open connections until the socket closes.
 * `printer.objects.subscribe` replaces this connection's own subscription and touches no other client's.
 */
export const ALLOWED_METHODS = [
  "server.connection.identify",
  "printer.info",
  "printer.objects.list",
  "printer.objects.subscribe",
] as const;

export type MoonrakerRequest =
  | {
      method: "server.connection.identify";
      params: { client_name: string; version: string; type: "other"; url: string; api_key?: string };
    }
  | { method: "printer.info" }
  | { method: "printer.objects.list" }
  | { method: "printer.objects.subscribe"; params: { objects: Record<string, string[]> } };

export function encodeRequest(request: MoonrakerRequest, id: number): string {
  if (!ALLOWED_METHODS.includes(request.method)) {
    throw new Error(`LayerYard only reads, so it does not send ${request.method}`);
  }
  return JSON.stringify({ jsonrpc: "2.0", id, ...request });
}

const attributes: [RegExp, string[]][] = [
  [/^webhooks$/, ["state", "state_message"]],
  [/^print_stats$/, ["state", "filename", "message", "print_duration", "info", "exception"]],
  [/^virtual_sdcard$/, ["progress"]],
  [/^display_status$/, ["progress"]],
  [/^extruder\d*$/, ["temperature", "target", "nozzle_diameter"]],
  [/^heater_bed$/, ["temperature", "target"]],
  [/^(heater_generic|temperature_fan) chamber$/, ["temperature", "target"]],
  [/^temperature_sensor (chamber|cavity)$/, ["temperature"]],
  [/^machine_state_manager$/, ["main_state"]],
  [
    /^print_task_config$/,
    [
      "filament_vendor",
      "filament_type",
      "filament_sub_type",
      "filament_color_rgba",
      "filament_color_multi",
      "filament_exist",
      "extruders_used",
    ],
  ],
];

/** The objects to follow, out of the ones this printer has. */
export const subscriptionFor = (objects: string[]): Record<string, string[]> =>
  Object.fromEntries(
    objects.flatMap((name) => {
      const wanted = attributes.find(([pattern]) => pattern.test(name));
      return wanted ? [[name, wanted[1]]] : [];
    }),
  );
