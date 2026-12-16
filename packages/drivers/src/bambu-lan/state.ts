// The merge and slot rules here are adapted from Bambuddy (https://github.com/maziggy/bambuddy), AGPL-3.0,
// backend/app/services/bambu_mqtt.py and backend/app/utils/tray_ids.py.
import { JsonObject, looseNumber, looseObject, looseText, objectList } from "../shared/loose.ts";

/** Everything the printer has said under `print` since this connection opened, laid over itself in order. */
export type BambuState = { print: JsonObject; firmware: string | null };

export const emptyState: BambuState = { print: {}, firmware: null };

/** Null when the message carries no status, such as the echo of another program's command. */
export function mergeMessage(state: BambuState, message: JsonObject): BambuState | null {
  const info = JsonObject.safeParse(message.info).data;
  if (info?.command === "get_version") {
    const system = objectList(info.module).find((module) => module.name === "ota");
    return { ...state, firmware: looseText.parse(system?.sw_ver) ?? state.firmware };
  }
  const update = JsonObject.safeParse(message.print).data;
  if (!update || (update.command !== undefined && update.command !== "push_status")) return null;

  const { ams, ...rest } = update;
  const print = overlay(state.print, rest);
  const amsUpdate = JsonObject.safeParse(ams).data;
  if (amsUpdate) print.ams = mergeAms(looseObject.parse(state.print.ams), amsUpdate);
  return { ...state, print };
}

/** Objects merge field by field, lists of things with an id merge by id, and everything else is replaced. */
function overlay(old: JsonObject, update: JsonObject): JsonObject {
  const merged = { ...old };
  for (const [key, value] of Object.entries(update)) merged[key] = overlayValue(old[key], value);
  return merged;
}

function overlayValue(old: unknown, value: unknown): unknown {
  if (Array.isArray(value) && Array.isArray(old) && hasIds(old) && hasIds(value)) {
    return mergeById(old, value, overlay);
  }
  const before = JsonObject.safeParse(old).data;
  const after = JsonObject.safeParse(value).data;
  return before && after ? overlay(before, after) : value;
}

const hasIds = (list: unknown[]): boolean => objectList(list).filter((item) => "id" in item).length === list.length;

function mergeById(
  old: unknown,
  update: unknown,
  merge: (old: JsonObject, update: JsonObject) => JsonObject,
): JsonObject[] {
  const items = new Map(objectList(old).map((item) => [String(item.id), item]));
  for (const item of objectList(update)) items.set(String(item.id), merge(items.get(String(item.id)) ?? {}, item));
  return [...items.values()].sort((a, b) => idOf(a) - idOf(b));
}

export const idOf = (item: JsonObject): number => looseNumber.parse(item.id) ?? -1;

const isHighTemperatureUnit = (id: number): boolean => id >= 128 && id <= 135;

function mergeAms(old: JsonObject, update: JsonObject): JsonObject {
  const listed = objectList(update.ams);
  const attached = hexBits(update.ams_exist_bits);
  const present = hexBits(update.tray_exist_bits);
  // A printer that is shutting down sends no spools at all. The spools are still there.
  const shuttingDown = present === 0 && update.power_on_flag === false;

  const units = mergeById(old.ams, listed, (oldUnit, unit) => ({
    ...oldUnit,
    ...unit,
    tray: mergeById(oldUnit.tray, unit.tray, (oldTray, tray) => mergeTray(idOf(unit), oldTray, tray)),
  }))
    .filter((unit) => !saysUnplugged(unit, listed, attached))
    .map((unit) => {
      if (present === null || shuttingDown) return unit;
      const trays = objectList(unit.tray).map((tray) => (hasSpool(unit, tray, present) ? tray : { id: tray.id }));
      return { ...unit, tray: trays };
    });
  return { ...old, ...update, ams: units };
}

function mergeTray(unitId: number, old: JsonObject, update: JsonObject): JsonObject {
  // State 11 is a loaded slot. A short update with any other state means the spool left, except on the AMS HT, which
  // uses another number for a loaded slot.
  const state = looseNumber.parse(update.state);
  const spoolLeft =
    update.tray_type === "" ||
    (state !== null && state !== 11 && !("tray_type" in update) && !isHighTemperatureUnit(unitId));
  if (spoolLeft) return { ...update, tray_type: "" };

  const merged = { ...old, ...update };
  // Regular updates often send the spool's tag blank although it has not changed.
  for (const tag of ["tag_uid", "tray_uuid"]) if (!isTag(update[tag])) merged[tag] = old[tag];
  return merged;
}

/** A Bambu spool has a radio tag. Without one the printer only guesses how much is left. */
export const isTag = (value: unknown): boolean => typeof value === "string" && /[^0]/.test(value.trim());

function saysUnplugged(unit: JsonObject, listed: JsonObject[], attached: number | null): boolean {
  if (attached === null || listed.some((other) => idOf(other) === idOf(unit))) return false;
  if (attached === 0 && listed.length === 0) return true;
  return idOf(unit) >= 0 && idOf(unit) <= 3 && ((attached >> idOf(unit)) & 1) === 0;
}

function hasSpool(unit: JsonObject, tray: JsonObject, present: number): boolean {
  const bit = isHighTemperatureUnit(idOf(unit)) ? 16 + idOf(unit) - 128 : idOf(unit) * 4 + idOf(tray);
  return bit < 0 || bit > 30 || ((present >> bit) & 1) === 1;
}

export function hexBits(value: unknown): number | null {
  const bits = typeof value === "string" && /^[0-9a-f]+$/i.test(value) ? Number.parseInt(value, 16) : value;
  return typeof bits === "number" && Number.isInteger(bits) ? bits : null;
}
