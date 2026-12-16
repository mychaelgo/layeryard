// The order in which messages count follows FarolPrint, GPL-3.0, apps/api/src/bridge/printer-bridge.ts.
import { JsonObject, looseNumber, looseObject, looseText, objectList } from "../shared/loose.ts";

export type KobraState = {
  /** The printer's own word for what it is doing. Null until it has said. */
  doing: string | null;
  /** Progress fields of the current or last job. */
  job: JsonObject;
  /** Why the printer paused or stopped. */
  code: number | null;
  message: string | null;
  temperatures: JsonObject;
  boxes: JsonObject[];
  firmware: string | null;
};

export const emptyState: KobraState = {
  doing: null,
  job: {},
  code: null,
  message: null,
  temperatures: {},
  boxes: [],
  firmware: null,
};

const ended = new Set(["finished", "failed", "stoped", "stopped", "canceled", "cancelled"]);

/** Null when the report says nothing this driver uses. */
export function mergeReport(state: KobraState, kind: string, report: JsonObject): KobraState | null {
  const data = looseObject.parse(report.data);
  switch (kind) {
    case "info":
      return mergeInfo(state, data);
    case "print":
      return mergePrint(state, report, data);
    // The printer spells it this way.
    case "tempature":
      return { ...state, temperatures: { ...state.temperatures, ...data } };
    case "multiColorBox":
      return report.state === "failed" || !Array.isArray(data.multi_color_box) ? null : mergeBoxes(state, report, data);
    default:
      return null;
  }
}

function mergeInfo(state: KobraState, data: JsonObject): KobraState {
  const project = looseObject.parse(data.project);
  const said = looseText.parse(project.state) ?? looseText.parse(data.state);
  // The printer goes back to "free" by itself once a print has ended, with the part still on the plate.
  const stillEnded = said === "free" && state.doing !== null && ended.has(state.doing);
  const doing = stillEnded ? state.doing : (said ?? state.doing);
  return {
    ...state,
    ...(doing === state.doing ? {} : { code: null, message: null }),
    doing,
    job: sameJob(state.job, project),
    temperatures: { ...state.temperatures, ...looseObject.parse(data.temp) },
    firmware: looseText.parse(data.version) ?? state.firmware,
  };
}

function mergePrint(state: KobraState, report: JsonObject, data: JsonObject): KobraState | null {
  const said = looseText.parse(report.state);
  // A changed setting, such as a new target temperature. It says nothing about the state.
  if (said === "updated") {
    const settings = Object.entries(looseObject.parse(data.settings)).filter(([name]) => name.startsWith("target_"));
    return { ...state, temperatures: { ...state.temperatures, ...Object.fromEntries(settings) } };
  }
  const aboutJob = ["filename", "taskid", "progress"].some((name) => name in data);
  // Without a job this is the printer refusing some program's request, not a failed print.
  if (said === "failed" && !aboutJob) return null;
  return {
    ...state,
    doing: said ?? state.doing,
    job: sameJob(state.job, data),
    code: looseNumber.parse(report.code),
    message: looseText.parse(report.msg),
  };
}

/** A new file or task starts from nothing, so the last job's layers never show on the next one. */
function sameJob(old: JsonObject, update: JsonObject): JsonObject {
  const changed = ["filename", "taskid"].some(
    (name) => update[name] !== undefined && old[name] !== undefined && String(update[name]) !== String(old[name]),
  );
  return changed ? update : { ...old, ...update };
}

function mergeBoxes(state: KobraState, report: JsonObject, data: JsonObject): KobraState {
  const listed = objectList(data.multi_color_box).filter((box) => looseNumber.parse(box.id) !== null);
  const before = new Map(state.boxes.map((box) => [String(box.id), box]));
  const merged = listed.map((box): JsonObject => {
    const old = before.get(String(box.id)) ?? {};
    return { ...old, ...box, slots: mergeSlots(old.slots, box.slots) };
  });
  // The answer to a question lists every box. A report the printer sends by itself may name only the one that changed.
  if (report.action !== "getInfo" && listed.length > 0) {
    const named = new Set(listed.map((box) => String(box.id)));
    merged.push(...state.boxes.filter((box) => !named.has(String(box.id))));
  }
  return { ...state, boxes: merged.sort((a, b) => Number(a.id) - Number(b.id)) };
}

function mergeSlots(old: unknown, update: unknown): JsonObject[] {
  const slots = new Map(objectList(old).map((slot, position) => [slotIndex(slot, position), slot]));
  objectList(update).forEach((slot, position) => {
    const index = slotIndex(slot, position);
    slots.set(index, { ...slots.get(index), ...slot, index });
  });
  return [...slots.entries()].sort(([a], [b]) => a - b).map(([, slot]) => slot);
}

const slotIndex = (slot: JsonObject, position: number): number => looseNumber.parse(slot.index) ?? position;
