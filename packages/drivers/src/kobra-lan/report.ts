// The states, spool fields and codes are from FarolPrint, GPL-3.0, docs/protocol.md, packages/shared/src/state.ts and
// apps/api/src/bridge/ams.ts. Its author checked them on a Kobra 4. Nobody has confirmed them on a Kobra X.
import { z } from "zod";
import {
  type Activity,
  type Feeder,
  type Filament,
  type Job,
  type PrinterReport,
  SlotId,
  ToolId,
} from "@layeryard/core";
import {
  type JsonObject,
  hexColor,
  jobName,
  layerOf,
  looseNumber,
  looseObject,
  looseText,
  objectList,
  percent,
  temperature,
} from "../shared/loose.ts";
import type { KobraState } from "./state.ts";

const nozzle = ToolId.parse("nozzle");

const Temperatures = z.object({
  curr_nozzle_temp: looseNumber,
  target_nozzle_temp: looseNumber,
  curr_hotbed_temp: looseNumber,
  target_hotbed_temp: looseNumber,
});

const JobFields = z.object({
  filename: looseText,
  progress: looseNumber,
  remain_time: looseNumber,
  curr_layer: looseNumber,
  total_layers: looseNumber,
});

/** Null until the printer has sent its state and both temperatures. */
export function toReport(state: KobraState): PrinterReport | null {
  const temps = Temperatures.parse(state.temperatures);
  const tool = temperature(temps.curr_nozzle_temp, temps.target_nozzle_temp);
  const bed = temperature(temps.curr_hotbed_temp, temps.target_hotbed_temp);
  if (!tool || !bed || state.doing === null) return null;

  const boxes = boxesOf(state.boxes);
  return {
    activity: activityOf(state, state.doing),
    tools: [
      {
        id: nozzle,
        label: "Nozzle",
        nozzleDiameterMm: null,
        temperature: tool,
        loadedSlot: boxes.find((box) => box.loaded !== null)?.loaded ?? null,
      },
    ],
    feeders: boxes.map((box) => box.feeder),
    bed,
    chamber: null,
    firmware: state.firmware,
  };
}

/** What `toReport` is still waiting for, in words. */
export function missingFrom(state: KobraState): string[] {
  const temps = Temperatures.parse(state.temperatures);
  return [
    state.doing === null ? "what it is doing" : null,
    temps.curr_hotbed_temp === null ? "its bed temperature" : null,
    temps.curr_nozzle_temp === null ? "its nozzle temperature" : null,
  ].filter((part) => part !== null);
}

function boxesOf(boxes: JsonObject[]): { feeder: Feeder; loaded: SlotId | null }[] {
  const ids = boxes.map((box) => looseNumber.parse(box.id));
  const hasAce = ids.some((id) => id !== null && id >= 0);
  return boxes.flatMap((box, position) => {
    const id = ids[position] ?? null;
    if (id === null) return [];
    const ace = id >= 0;
    const prefix = !ace ? "spool" : id === 0 ? "ace" : `ace${id + 1}`;
    const slotId = (index: number) => SlotId.parse(`${prefix}-${index + 1}`);
    // With an ACE fitted, the fourth direct input is where the ACE itself plugs in.
    const slots = objectList(box.slots).slice(0, !ace && hasAce ? 3 : undefined);
    if (slots.length === 0) return [];

    const indexes = slots.map((slot, place) => looseNumber.parse(slot.index) ?? place);
    const loaded = looseNumber.parse(box.loaded_slot);
    return [
      {
        loaded: loaded !== null && indexes.includes(loaded) ? slotId(loaded) : null,
        feeder: {
          id: ace ? prefix : "holder",
          kind: ace ? "ace" : "spool-holder",
          label: !ace ? "Spool holder" : id === 0 ? "ACE" : `ACE ${id + 1}`,
          humidityPct: humidityOf(box),
          slots: slots.map((slot, place) => {
            const index = indexes[place] ?? place;
            return { id: slotId(index), label: String(index + 1), filament: filamentOf(slot), reaches: [nozzle] };
          }),
        },
      },
    ];
  });
}

function humidityOf(box: JsonObject): number | null {
  const value = looseNumber.parse(looseObject.parse(box.drying_status).humidity) ?? looseNumber.parse(box.humidity);
  return value !== null && value > 0 ? percent(value) : null;
}

const noSpool = 4;

function filamentOf(slot: JsonObject): Filament | null {
  const material = looseText.parse(slot.type);
  const several = Array.isArray(slot.color_group) ? slot.color_group.flatMap((color) => rgb(color) ?? []) : [];
  const single = rgb(slot.color);
  const colors = several.length > 1 ? several : single ? [single] : several;
  if (looseNumber.parse(slot.status) === noSpool || !material || colors.length === 0) return null;
  const left = looseNumber.parse(slot.weight);
  return {
    material,
    name: null,
    colors,
    remainingPct: left !== null && left >= 0 && left <= 100 ? left : null,
  };
}

/** A colour comes as red, green and blue from 0 to 255, sometimes with a share of the spool after them. */
function rgb(value: unknown): string | null {
  const parts = Array.isArray(value) ? value.slice(0, 3).map((part) => looseNumber.parse(part)) : [];
  if (parts.length < 3) return null;
  const hex = parts.map((part) =>
    part !== null && Number.isInteger(part) && part >= 0 && part <= 255 ? part.toString(16).padStart(2, "0") : "?",
  );
  return hexColor(hex.join(""));
}

/** Work that comes before the first layer. The same words later on are part of the print. */
const preparing = new Set([
  "preheating",
  "auto_leveling",
  "vibrating",
  "flow_calibrating",
  "checking",
  "init",
  "drying",
  "downloading",
  "slicing",
  "waiting",
  "hotbed_heating",
  "hotbed_cooling_off",
  "nozzle_heating",
  "nozzle_cooling",
  "nozzle_cooling_off",
  "nozzle_purging",
  "nozzle_wiping",
  "frequency_sweeping",
  "z_offset_calibrating",
  "filament_cutting",
  "extfilbox_filament_feeding",
  "extfilbox_filament_unfeeding",
  "ace_filament_feeding",
  "ace_filament_unfeeding",
]);

const reasons: Record<number, string> = {
  10401: "Paused by a person",
  10402: "Filament ran out",
  11518: "Filament is stuck or the nozzle is clogged",
  11842: "Filament is tangled or the nozzle is clogged",
};
const stoppedByPerson = 10601;

function activityOf(state: KobraState, doing: string): Activity {
  const job = jobOf(state);
  const reason = reasons[state.code ?? 0] ?? state.message;
  if (preparing.has(doing)) {
    return (job.layer?.current ?? 0) > 0 ? { kind: "printing", job } : { kind: "preparing", job: { ...job, progressPct: 0 } };
  }
  switch (doing) {
    case "free":
      return { kind: "idle" };
    case "busy":
      return { kind: "preparing", job: { ...job, name: "Work started on the printer", progressPct: 0 } };
    case "printing":
    case "resuming":
    case "resumed":
    case "stopping":
      return { kind: "printing", job };
    case "pausing":
    case "paused":
    case "pause":
      return { kind: "paused", job, reason };
    case "finished":
      return { kind: "finished", job: { ...job, progressPct: 100, remainingSeconds: 0 } };
    case "stoped":
    case "stopped":
    case "canceled":
    case "cancelled":
      return {
        kind: "failed",
        job,
        reason: state.code === null || state.code === stoppedByPerson ? "The print was cancelled" : `The print was stopped${reason ? `. ${reason}` : ""}`,
      };
    case "failed":
      return { kind: "failed", job, reason: reason ?? "The print failed. The printer gives no reason." };
    default:
      return {
        kind: "failed",
        job: null,
        reason: `The printer reports a state LayerYard does not know: ${doing}. Look at its screen.`,
      };
  }
}

function jobOf(state: KobraState): Job {
  const job = JobFields.parse(state.job);
  return {
    name: jobName(job.filename),
    progressPct: percent(job.progress ?? 0),
    layer: layerOf(job.curr_layer, job.total_layers),
    remainingSeconds: job.remain_time === null || job.remain_time < 0 ? null : Math.round(job.remain_time * 60),
    usesSlots: [],
  };
}
