// What the fields mean is taken from Bambuddy (https://github.com/maziggy/bambuddy), AGPL-3.0,
// backend/app/services/bambu_mqtt.py, backend/app/utils/tray_ids.py and backend/app/main.py.
import { z } from "zod";
import {
  type Activity,
  type Feeder,
  type Filament,
  type Job,
  type PrinterReport,
  type Slot,
  SlotId,
  type Temperature,
  type Tool,
  ToolId,
} from "@layeryard/core";
import {
  JsonObject,
  hexColor,
  jobName,
  layerOf,
  looseList,
  looseNumber,
  looseObject,
  looseText,
  objectList,
  percent,
  temperature,
} from "../shared/loose.ts";
import { type BambuState, hexBits, idOf, isTag } from "./state.ts";

const infoList = looseObject.pipe(z.object({ info: looseList }));
const Ctc = looseObject.pipe(
  z.object({ info: looseObject.pipe(z.object({ temp: looseNumber, target: looseNumber })) }),
);

const Print = z.object({
  gcode_state: looseText,
  stg_cur: looseNumber,
  subtask_name: looseText,
  gcode_file: looseText,
  mc_percent: looseNumber,
  mc_remaining_time: looseNumber,
  layer_num: looseNumber,
  total_layer_num: looseNumber,
  print_error: looseNumber,
  hms: looseList,
  mapping: z.array(looseNumber).catch([]),
  bed_temper: looseNumber,
  bed_target_temper: looseNumber,
  nozzle_temper: looseNumber,
  nozzle_target_temper: looseNumber,
  nozzle_diameter: looseNumber,
  chamber_temper: looseNumber,
  info: looseObject.pipe(z.object({ temp: looseNumber })),
  ams: looseObject.pipe(z.object({ ams: looseList, tray_now: looseNumber })),
  vir_slot: looseList,
  vt_tray: looseObject,
  device: looseObject.pipe(
    z.object({ extruder: infoList, nozzle: infoList, ctc: Ctc, fila_switch: JsonObject.optional().catch(undefined) }),
  ),
});
type Print = z.infer<typeof Print>;

const right = ToolId.parse("right");
const left = ToolId.parse("left");
const only = ToolId.parse("nozzle");

/** The printer numbers the right nozzle 0 and the left one 1. */
const twoNozzles = [
  { extruder: 1, id: left, label: "Left nozzle" },
  { extruder: 0, id: right, label: "Right nozzle" },
];

/** Null until the printer has sent its state and a temperature for the bed and for every nozzle. */
export function toReport(state: BambuState): PrinterReport | null {
  const print = Print.parse(state.print);
  const bed = temperature(print.bed_temper, print.bed_target_temper);
  const tools = toolsOf(print);
  if (!bed || !tools || print.gcode_state === null) return null;

  const feeders = feedersOf(print, tools);
  const slots = new Set(feeders.flatMap((feeder) => feeder.slots.map((slot) => slot.id)));
  return {
    activity: activityOf(print, print.gcode_state, slots),
    tools: tools.map((tool) => ({
      ...tool,
      loadedSlot: tool.loadedSlot !== null && slots.has(tool.loadedSlot) ? tool.loadedSlot : null,
    })),
    feeders,
    bed,
    chamber: chamberOf(print),
    firmware: state.firmware,
  };
}

/** What `toReport` is still waiting for, in words. */
export function missingFrom(state: BambuState): string[] {
  const print = Print.parse(state.print);
  return [
    print.gcode_state === null ? "what it is doing" : null,
    print.bed_temper === null ? "its bed temperature" : null,
    toolsOf(print) === null ? "its nozzle temperatures" : null,
  ].filter((part) => part !== null);
}

/** A heater that is on sends its target in the high half of the number. No nozzle or chamber reaches 500 °C. */
function unpack(value: number | null): Temperature | null {
  if (value === null) return null;
  return value > 500 ? { current: value % 65536, target: Math.trunc(value / 65536) } : { current: value, target: 0 };
}

function chamberOf(print: Print): Temperature | null {
  const { temp, target } = print.device.ctc.info;
  const chamber = unpack(print.chamber_temper) ?? unpack(print.info.temp) ?? unpack(temp);
  return chamber && { ...chamber, target: target ?? chamber.target };
}

function toolsOf(print: Print): Tool[] | null {
  const extruders = print.device.extruder.info;
  if (extruders.length < 2) {
    const nozzle = temperature(print.nozzle_temper, print.nozzle_target_temper);
    if (!nozzle) return null;
    return [
      {
        id: only,
        label: "Nozzle",
        nozzleDiameterMm: positive(print.nozzle_diameter),
        temperature: nozzle,
        loadedSlot: slotOfTray(print.ams.tray_now),
      },
    ];
  }

  const tools: Tool[] = [];
  for (const { extruder, id, label } of twoNozzles) {
    const entry = extruders.find((item) => idOf(item) === extruder);
    // `nozzle_temper` repeats only one of the two nozzles, so it is no use here.
    const nozzle = unpack(looseNumber.parse(entry?.temp));
    if (!entry || !nozzle) return null;
    const fitted = print.device.nozzle.info.find((item) => idOf(item) === extruder);
    tools.push({
      id,
      label,
      nozzleDiameterMm: positive(looseNumber.parse(fitted?.diameter)),
      temperature: nozzle,
      loadedSlot: slotOfWire(looseNumber.parse(entry.snow)),
    });
  }
  return tools;
}

const positive = (value: number | null): number | null => (value !== null && value > 0 ? value : null);

const letter = (index: number): string => String.fromCharCode(65 + index);

const amsSlot = (unit: number, tray: number): SlotId => {
  if (unit >= 128) return SlotId.parse(`ht-${letter(unit - 128).toLowerCase()}`);
  return SlotId.parse(`${letter(unit).toLowerCase()}${tray + 1}`);
};
const externalLeft = SlotId.parse("ext-left");
const externalRight = SlotId.parse("ext-right");

/**
 * `snow` and `mapping` carry the unit in the high byte and the tray in the low one. Tray 255 is nothing: an X2D with
 * both nozzles empty sends 0xFEFF for the left one and 0xFFFF for the right one.
 */
function slotOfWire(value: number | null): SlotId | null {
  if (value === null || value < 0 || value >= 0xffff) return null;
  const unit = value >> 8;
  const tray = value & 0xff;
  if (tray === 255) return null;
  if (unit === 254) return externalLeft;
  if (unit === 255) return externalRight;
  return tray < 4 && (unit < 26 || (unit >= 128 && unit <= 135)) ? amsSlot(unit, tray) : null;
}

/** `tray_now` on a printer with one nozzle. It counts trays across units, 254 is the spool holder, 255 is nothing. */
function slotOfTray(value: number | null): SlotId | null {
  if (value === null || value < 0 || value === 255) return null;
  if (value === 254) return externalLeft;
  return value >= 128 ? amsSlot(value, 0) : amsSlot(value >> 2, value & 3);
}

const unitNames: Record<number, string> = { 1: "AMS", 2: "AMS lite", 3: "AMS 2 Pro", 4: "AMS HT" };

function feedersOf(print: Print, tools: Tool[]): Feeder[] {
  const units = print.ams.ams.flatMap((unit): Feeder[] => {
    const id = idOf(unit);
    const trays = objectList(unit.tray).filter((tray) => idOf(tray) >= 0);
    if (id < 0 || id > 135 || trays.length === 0) return [];
    const bits = hexBits(unit.info);
    const single = id >= 128;
    const name = letter(single ? id - 128 : id);
    const reaches = reachOf(bits, tools);
    return [
      {
        id: single ? `ams-ht-${name.toLowerCase()}` : `ams-${name.toLowerCase()}`,
        kind: "ams",
        label: `${unitNames[(bits ?? 0) & 0xf] ?? (single ? "AMS HT" : "AMS")} ${name}`,
        humidityPct: humidityOf(unit),
        slots: trays.map((tray): Slot => ({
          id: amsSlot(id, idOf(tray)),
          label: single ? `HT-${name}` : `${name}${idOf(tray) + 1}`,
          filament: filamentOf(tray),
          reaches,
        })),
      },
    ];
  });
  return [...units, ...externalSpools(print, tools)];
}

/** `humidity` is only a step from 1 to 5. The percentage is in `humidity_raw`, and older units do not send it. */
function humidityOf(unit: JsonObject): number | null {
  const raw = positive(looseNumber.parse(unit.humidity_raw));
  return raw === null ? null : percent(raw);
}

/**
 * Bits 8 to 11 name the nozzle a unit is plumbed to. Any other number there means the printer has not fixed it, as with
 * a Filament Track Switch, so both nozzles stay possible.
 */
function reachOf(bits: number | null, tools: Tool[]): ToolId[] {
  const nozzle = bits === null ? null : (bits >> 8) & 0xf;
  const fixed = tools.length === 2 ? twoNozzles.find((tool) => tool.extruder === nozzle) : undefined;
  return fixed ? [fixed.id] : tools.map((tool) => tool.id);
}

function externalSpools(print: Print, tools: Tool[]): Feeder[] {
  const holder = (id: SlotId, label: string, tray: JsonObject, reaches: ToolId[]): Feeder => ({
    id: `holder-${id}`,
    kind: "spool-holder",
    label,
    humidityPct: null,
    slots: [{ id, label: "External", filament: filamentOf(tray), reaches }],
  });
  if (tools.length < 2) {
    const tray = print.vir_slot[0] ?? print.vt_tray;
    return Object.keys(tray).length > 0 ? [holder(externalLeft, "External spool", tray, [only])] : [];
  }
  return print.vir_slot.flatMap((tray) => {
    if (idOf(tray) === 254) return [holder(externalLeft, "Left external spool", tray, [left])];
    if (idOf(tray) === 255) return [holder(externalRight, "Right external spool", tray, [right])];
    return [];
  });
}

function filamentOf(tray: JsonObject): Filament | null {
  const material = looseText.parse(tray.tray_type);
  const several = Array.isArray(tray.cols) ? tray.cols.flatMap((color) => hexColor(color) ?? []) : [];
  const single = hexColor(tray.tray_color);
  const colors = several.length > 1 ? several : single ? [single] : several;
  if (!material || colors.length === 0) return null;
  const remain = looseNumber.parse(tray.remain);
  const measured = remain !== null && remain >= 0 && (isTag(tray.tag_uid) || isTag(tray.tray_uuid));
  return { material, name: looseText.parse(tray.tray_sub_brands), colors, remainingPct: measured ? percent(remain) : null };
}

const pauseStages: Record<number, string> = {
  5: "The print file asked for a pause",
  6: "Filament ran out",
  16: "Paused by a person",
  17: "The front cover came off",
  20: "Nozzle temperature problem",
  21: "Bed temperature problem",
  23: "The motors lost steps",
  26: "The AMS is not responding",
  27: "The heatbreak fan is too slow",
  28: "Chamber temperature problem",
  30: "The print file asked for a pause",
  32: "Filament is clumped on the nozzle",
  33: "Filament cutter problem",
  34: "First layer problem",
  35: "The nozzle is clogged",
};

const cancelled = new Set(["0300_400C", "0500_400E"]);

const faults: [RegExp, string][] = [
  [/^(0300_8004|07[0-9A-F]{2}_8011)$/, "Filament ran out"],
  [/^(0300_4006|0300_8016|0300_801C|070[0-9A-F]_80(03|07|13))$/, "The nozzle or extruder is clogged"],
  [/^(0300_4057|0300_4068|0300_800C)$/, "The layers shifted"],
  [/^(0300_8003|0C00_8042)$/, "The camera saw the print come loose"],
];

/** The codes on the printer's screen. Numbers under 0x4000 are progress notes, not errors. */
function errorCodes(print: Print): string[] {
  const hex = (value: number) => value.toString(16).toUpperCase().padStart(4, "0");
  const code = (module: number, number: number) => (number < 0x4000 ? [] : [`${hex(module)}_${hex(number)}`]);
  const main = print.print_error ?? 0;
  return [
    ...code(Math.trunc(main / 65536), main % 65536),
    ...print.hms.flatMap((entry) => {
      const attr = looseNumber.parse(entry.attr) ?? 0;
      return code(Math.trunc(attr / 65536), (looseNumber.parse(entry.code) ?? 0) % 65536);
    }),
  ];
}

function faultOf(codes: string[]): string | null {
  for (const code of codes) {
    const known = faults.find(([pattern]) => pattern.test(code));
    if (known) return known[1];
  }
  return codes[0] ? `The printer shows error ${codes[0].replace("_", "-")}` : null;
}

function activityOf(print: Print, gcodeState: string, slots: Set<SlotId>): Activity {
  const job = jobOf(print, slots);
  const codes = errorCodes(print);
  switch (gcodeState.toUpperCase()) {
    case "IDLE":
      return { kind: "idle" };
    case "PREPARE":
    case "SLICING":
      return { kind: "preparing", job };
    case "RUNNING": {
      const warmingUp = (print.stg_cur ?? 0) > 0 && print.stg_cur !== 255 && (print.layer_num ?? 0) < 1;
      return { kind: warmingUp ? "preparing" : "printing", job };
    }
    case "PAUSE":
      return { kind: "paused", job, reason: pauseStages[print.stg_cur ?? -1] ?? faultOf(codes) };
    case "FINISH":
      return { kind: "finished", job: { ...job, progressPct: 100, remainingSeconds: 0 } };
    case "FAILED":
      return {
        kind: "failed",
        job,
        reason: codes.some((code) => cancelled.has(code))
          ? "The print was cancelled"
          : (faultOf(codes) ?? "The print stopped before it was done. The printer gives no reason."),
      };
    default:
      return {
        kind: "failed",
        job: null,
        reason: `The printer reports a state LayerYard does not know: ${gcodeState}. Look at its screen.`,
      };
  }
}

function jobOf(print: Print, slots: Set<SlotId>): Job {
  const used = print.mapping.flatMap((value) => slotOfWire(value) ?? []).filter((slot) => slots.has(slot));
  return {
    name: jobName(print.subtask_name ?? print.gcode_file),
    progressPct: percent(print.mc_percent ?? 0),
    layer: layerOf(print.layer_num, print.total_layer_num),
    remainingSeconds:
      print.mc_remaining_time === null || print.mc_remaining_time < 0 ? null : Math.round(print.mc_remaining_time * 60),
    usesSlots: [...new Set(used)],
  };
}
