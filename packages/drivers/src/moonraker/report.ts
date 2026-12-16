// Field names and meanings come from Snapmaker's own U1 sources, github.com/Snapmaker/u1-klipper, in
// klippy/extras/print_task_config.py, print_stats.py and machine_state_manager.py. Other Klipper printers lack the
// last part of these objects, and then report no filament.
import { z } from "zod";
import { type Activity, type Feeder, type Job, type PrinterReport, SlotId, type Tool, ToolId } from "@layeryard/core";
import {
  type JsonObject,
  hexColor,
  jobName,
  layerOf,
  looseNumber,
  looseObject,
  looseText,
  percent,
  temperature,
} from "../shared/loose.ts";

/** Klipper's status, one entry per object. */
export type KlipperState = Record<string, JsonObject>;

/** An update names only what changed, and carries each changed attribute whole. */
export function mergeStatus(state: KlipperState, update: unknown): KlipperState {
  const merged = { ...state };
  for (const [name, fields] of Object.entries(looseObject.parse(update))) {
    merged[name] = { ...merged[name], ...looseObject.parse(fields) };
  }
  return merged;
}

const Heater = z.object({ temperature: looseNumber, target: looseNumber, nozzle_diameter: looseNumber });
const Progress = z.object({ progress: looseNumber });
const Webhooks = z.object({ state: looseText, state_message: looseText });
const Machine = z.object({ main_state: looseNumber });
const PrintStats = z.object({
  state: looseText,
  filename: looseText,
  message: looseText,
  print_duration: looseNumber,
  info: looseObject.pipe(z.object({ current_layer: looseNumber, total_layer: looseNumber })),
  exception: looseObject.pipe(z.object({ message: looseText })),
});

const list = z.array(z.unknown()).catch([]);
const TaskConfig = z.object({
  filament_vendor: list,
  filament_type: list,
  filament_sub_type: list,
  filament_color_rgba: list,
  filament_color_multi: list,
  filament_exist: list,
  extruders_used: list,
});
const MultiColor = z.object({ nums: looseNumber, colors: list });

const read = <T extends z.ZodType>(schema: T, state: KlipperState, name: string): z.infer<T> =>
  schema.parse(state[name] ?? {});

const named = (value: unknown): string | null => {
  const text = looseText.parse(value);
  return text === null || text.toUpperCase() === "NONE" ? null : text;
};

const toolNumber = (extruder: string): number => Number(extruder.slice("extruder".length) || "0") + 1;

/** Null until the printer has sent a temperature for the bed and for every nozzle. */
export function toReport(state: KlipperState, firmware: string | null): PrinterReport | null {
  const bedHeater = read(Heater, state, "heater_bed");
  const bed = temperature(bedHeater.temperature, bedHeater.target);
  const extruders = Object.keys(state)
    .filter((name) => /^extruder\d*$/.test(name))
    .sort((a, b) => toolNumber(a) - toolNumber(b));
  if (!bed || extruders.length === 0) return null;

  const feeders = state.print_task_config ? spoolHolders(state, extruders) : [];
  const loaded = read(TaskConfig, state, "print_task_config").filament_exist;

  const tools: Tool[] = [];
  for (const name of extruders) {
    const heater = read(Heater, state, name);
    const nozzle = temperature(heater.temperature, heater.target);
    if (!nozzle) return null;
    const number = toolNumber(name);
    tools.push({
      id: ToolId.parse(`t${number}`),
      label: extruders.length === 1 ? "Nozzle" : `T${number}`,
      nozzleDiameterMm: heater.nozzle_diameter && heater.nozzle_diameter > 0 ? heater.nozzle_diameter : null,
      temperature: nozzle,
      loadedSlot: loaded[number - 1] === true ? SlotId.parse(`spool-${number}`) : null,
    });
  }

  return { activity: activityOf(state), tools, feeders, bed, chamber: chamberOf(state), firmware };
}

/** What `toReport` is still waiting for, in words. */
export function missingFrom(state: KlipperState): string[] {
  const extruders = Object.keys(state).filter((name) => /^extruder\d*$/.test(name));
  const cold = extruders.filter((name) => read(Heater, state, name).temperature === null);
  return [
    read(Heater, state, "heater_bed").temperature === null ? "its bed temperature" : null,
    extruders.length === 0 || cold.length > 0 ? "its nozzle temperatures" : null,
  ].filter((part) => part !== null);
}

export const isKlipperReady = (state: KlipperState): boolean => read(Webhooks, state, "webhooks").state === "ready";

function chamberOf(state: KlipperState): PrinterReport["chamber"] {
  const name = Object.keys(state).find((key) => / (chamber|cavity)$/.test(key));
  if (!name) return null;
  const { temperature: current, target } = read(Heater, state, name);
  return temperature(current, target);
}

/** Each U1 spool feeds its own toolhead, so each is a holder with one slot. The printer does not measure what is left. */
function spoolHolders(state: KlipperState, extruders: string[]): Feeder[] {
  const task = read(TaskConfig, state, "print_task_config");
  return extruders.map((name) => {
    const number = toolNumber(name);
    const index = number - 1;
    const material = named(task.filament_type[index]);
    const colors = colorsOf(task.filament_color_multi[index], task.filament_color_rgba[index]);
    const known = task.filament_exist[index] === true && material !== null && colors.length > 0;
    const extra = [named(task.filament_vendor[index]), named(task.filament_sub_type[index])];
    return {
      id: `holder-${number}`,
      kind: "spool-holder",
      label: `Spool holder ${number}`,
      humidityPct: null,
      slots: [
        {
          id: SlotId.parse(`spool-${number}`),
          label: `T${number}`,
          filament: known
            ? {
                material,
                name: extra.some(Boolean) ? [extra[0], material, extra[1]].filter(Boolean).join(" ") : null,
                colors,
                remainingPct: null,
              }
            : null,
          reaches: [ToolId.parse(`t${number}`)],
        },
      ],
    };
  });
}

function colorsOf(multi: unknown, single: unknown): string[] {
  const parsed = MultiColor.safeParse(multi).data;
  const several = parsed?.colors.slice(0, parsed.nums ?? 0).flatMap((color) => hexColor(color) ?? []) ?? [];
  return several.length > 0 ? several : [hexColor(single)].filter((color) => color !== null);
}

/** Work the U1 does outside a print, from `MainState` in machine_state_manager.py. */
const busyWith: Record<number, string> = {
  1: "Getting ready to print",
  2: "Calibrating toolhead offsets",
  3: "Levelling the bed",
  4: "Calibrating flow",
  5: "Calibrating vibration",
  6: "Updating firmware",
  8: "Checking bed screws",
  9: "Loading filament",
  10: "Unloading filament",
  11: "Loading filament by hand",
  12: "Calibrating toolhead parking",
  13: "Calibrating the home position",
  14: "Calibrating vibration",
};

const task = (name: string): Job => ({ name, progressPct: 0, layer: null, remainingSeconds: null, usesSlots: [] });

function activityOf(state: KlipperState): Activity {
  const klipper = read(Webhooks, state, "webhooks");
  if (klipper.state !== null && klipper.state !== "ready") {
    const detail = klipper.state_message?.split("\n")[0];
    return {
      kind: "failed",
      job: null,
      reason: `The printer's firmware stopped${detail ? `: ${detail}` : ""}. Look at the printer, then restart it.`,
    };
  }

  const stats = read(PrintStats, state, "print_stats");
  const message = stats.message ?? stats.exception.message;
  switch (stats.state) {
    case "standby":
      return standby(read(Machine, state, "machine_state_manager").main_state);
    case "printing": {
      const job = jobOf(state);
      // Klipper holds the print time at zero until the first filament is pushed out.
      return { kind: stats.print_duration === 0 ? "preparing" : "printing", job };
    }
    case "paused":
      return { kind: "paused", job: jobOf(state), reason: message };
    case "complete":
      return { kind: "finished", job: { ...jobOf(state), progressPct: 100, remainingSeconds: 0 } };
    case "cancelled":
      return { kind: "failed", job: jobOf(state), reason: "The print was cancelled" };
    case "error":
      return { kind: "failed", job: jobOf(state), reason: message ?? "The print stopped with an error" };
    default:
      return unknown(stats.state);
  }
}

function standby(mainState: number | null): Activity {
  if (mainState === null || mainState === 0) return { kind: "idle" };
  if (mainState === 7) return { kind: "failed", job: null, reason: "The printer reports a fault. Look at its screen." };
  const work = busyWith[mainState];
  return work ? { kind: "preparing", job: task(work) } : unknown(`machine state ${mainState}`);
}

const unknown = (state: string | null): Activity => ({
  kind: "failed",
  job: null,
  reason: state
    ? `The printer reports a state LayerYard does not know: ${state}. Look at its screen.`
    : "The printer does not say what it is doing. Look at its screen.",
});

function jobOf(state: KlipperState): Job {
  const stats = read(PrintStats, state, "print_stats");
  const fraction =
    read(Progress, state, "display_status").progress ?? read(Progress, state, "virtual_sdcard").progress ?? 0;
  const used = read(TaskConfig, state, "print_task_config").extruders_used;
  return {
    name: jobName(stats.filename),
    progressPct: percent(fraction * 100),
    layer: layerOf(stats.info.current_layer, stats.info.total_layer),
    remainingSeconds: remainingOf(stats.print_duration, fraction),
    usesSlots: used.flatMap((inUse, index) => (inUse === true ? [SlotId.parse(`spool-${index + 1}`)] : [])),
  };
}

/** Klipper gives no time left, so this assumes the rest prints at the pace so far. Too early to say under 5 percent. */
const remainingOf = (printedSeconds: number | null, fraction: number): number | null =>
  printedSeconds === null || printedSeconds <= 0 || fraction < 0.05 || fraction > 1
    ? null
    : Math.round((printedSeconds * (1 - fraction)) / fraction);
