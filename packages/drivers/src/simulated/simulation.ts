import type { Activity, Feeder, Job, PrinterReport, SlotId, Temperature, Tool } from "@layeryard/core";
import { type Machine, MINUTE, type Phase, type SimJob } from "./machines.ts";

export type SimState = {
  /** The job on the plate, or the next one while idle. */
  job: SimJob;
  phase: Phase;
  /** Spool amounts when the current job started, plus any spool added since. Null when it cannot be measured. */
  spools: ReadonlyMap<SlotId, number | null>;
  heat: { tools: number[]; bed: number; chamber: number };
};

const PHASE_MS = {
  idle: 2 * MINUTE,
  preparing: 3 * MINUTE,
  finished: 5 * MINUTE,
  /** How long until someone loads a new spool. */
  paused: 10 * MINUTE,
};

const ROOM_C = 25;

const DEGREES_PER_SECOND = {
  nozzle: { up: 3, down: 1 },
  bed: { up: 0.5, down: 0.1 },
  chamber: { up: 0.15, down: 0.05 },
};

export function start(machine: Machine): SimState {
  const state: SimState = {
    job: machine.jobs[0],
    phase: machine.start,
    spools: new Map(
      machine.feeders.flatMap((feeder) =>
        feeder.slots.flatMap(({ id, filament }) => (filament ? [[id, filament.remainingPct] as const] : [])),
      ),
    ),
    heat: { tools: [], bed: 0, chamber: 0 },
  };
  const target = targets(machine, state);
  return {
    ...state,
    heat: {
      tools: target.tools.map(restingTemperature),
      bed: restingTemperature(target.bed),
      chamber: restingTemperature(target.chamber),
    },
  };
}

/** Moves the printer forward. One long step gives the same result as many short ones. */
export function step(machine: Machine, state: SimState, elapsedMs: number): SimState {
  let current = state;
  let left = elapsedMs;
  for (;;) {
    const phaseLeft = msLeftInPhase(current);
    if (left < phaseLeft) return spend(machine, current, left);
    current = nextPhase(machine, spend(machine, current, phaseLeft));
    left -= phaseLeft;
  }
}

export function report(machine: Machine, state: SimState): PrinterReport {
  const target = targets(machine, state);
  const temperature = (current: number, target: number): Temperature => ({
    current: Math.round(current * 10) / 10,
    target,
  });
  return {
    activity: activity(machine, state),
    tools: machine.tools.map((tool, index) => ({
      ...tool,
      temperature: temperature(state.heat.tools[index] ?? ROOM_C, target.tools[index] ?? 0),
      loadedSlot: loadedSlot(machine, state, tool.id),
    })),
    feeders: machine.feeders.map((feeder) => ({
      ...feeder,
      slots: feeder.slots.map((slot) => ({
        ...slot,
        filament: slot.filament && { ...slot.filament, remainingPct: remainingPct(state, slot.id) },
      })),
    })),
    bed: temperature(state.heat.bed, target.bed),
    chamber: machine.chamberC === null ? null : temperature(state.heat.chamber, target.chamber),
    firmware: "Simulated",
  };
}

function msLeftInPhase({ job, phase, spools }: SimState): number {
  if (phase.kind !== "printing") return PHASE_MS[phase.kind] - phase.ms;
  const end = runOut(job, spools)?.atMs ?? job.printMs;
  return Math.max(0, end - phase.printedMs);
}

/** The first slot that empties before the job ends, or null when there is enough. */
function runOut(job: SimJob, spools: SimState["spools"]): { slot: SlotId; atMs: number } | null {
  const short = job.uses.flatMap(({ slot, pct }) => {
    const loaded = spools.get(slot) ?? null;
    return loaded === null || loaded >= pct ? [] : [{ slot, atMs: Math.ceil((loaded / pct) * job.printMs) }];
  });
  return short.sort((a, b) => a.atMs - b.atMs)[0] ?? null;
}

function spend(machine: Machine, state: SimState, ms: number): SimState {
  const { phase } = state;
  const target = targets(machine, state);
  const { nozzle, bed, chamber } = DEGREES_PER_SECOND;
  return {
    ...state,
    phase: phase.kind === "printing" ? { ...phase, printedMs: phase.printedMs + ms } : { ...phase, ms: phase.ms + ms },
    heat: {
      tools: state.heat.tools.map((current, index) => approach(current, target.tools[index] ?? 0, nozzle, ms)),
      bed: approach(state.heat.bed, target.bed, bed, ms),
      chamber: approach(state.heat.chamber, target.chamber, chamber, ms),
    },
  };
}

function nextPhase(machine: Machine, state: SimState): SimState {
  const { job, phase, spools } = state;
  switch (phase.kind) {
    case "idle":
      return { ...state, phase: { kind: "preparing", ms: 0 } };
    case "preparing":
      return { ...state, phase: { kind: "printing", printedMs: 0 } };
    case "printing": {
      const empty = runOut(job, spools);
      return empty
        ? { ...state, phase: { kind: "paused", printedMs: phase.printedMs, slot: empty.slot, ms: 0 } }
        : { ...state, phase: { kind: "finished", ms: 0 } };
    }
    case "paused":
      return {
        ...state,
        phase: { kind: "printing", printedMs: phase.printedMs },
        spools: addToSpool(spools, phase.slot, 100),
      };
    case "finished":
      return {
        ...state,
        phase: { kind: "idle", ms: 0 },
        spools: job.uses.reduce((left, { slot, pct }) => addToSpool(left, slot, -pct), spools),
        job: machine.jobs[(machine.jobs.indexOf(job) + 1) % machine.jobs.length] ?? machine.jobs[0],
      };
    default: {
      const _exhaustive: never = phase;
      return _exhaustive;
    }
  }
}

function addToSpool(spools: SimState["spools"], slot: SlotId, pct: number): SimState["spools"] {
  const loaded = spools.get(slot) ?? null;
  return loaded === null ? spools : new Map(spools).set(slot, loaded + pct);
}

function printedMs({ job, phase }: SimState): number {
  switch (phase.kind) {
    case "printing":
    case "paused":
      return phase.printedMs;
    case "finished":
      return job.printMs;
    case "idle":
    case "preparing":
      return 0;
  }
}

/** Share of the job printed so far, from 0 to 1. */
function printedShare(state: SimState): number {
  return printedMs(state) / state.job.printMs;
}

function remainingPct(state: SimState, slot: SlotId): number | null {
  const loaded = state.spools.get(slot) ?? null;
  if (loaded === null) return null;
  const used = (state.job.uses.find((use) => use.slot === slot)?.pct ?? 0) * printedShare(state);
  return Math.min(100, Math.max(0, Math.round(loaded - used)));
}

function activity(machine: Machine, state: SimState): Activity {
  const { phase } = state;
  switch (phase.kind) {
    case "idle":
      return { kind: "idle" };
    case "paused":
      return { kind: "paused", job: jobReport(state), reason: `Slot ${slotLabel(machine, phase.slot)} ran out of filament` };
    default:
      return { kind: phase.kind, job: jobReport(state) };
  }
}

function slotLabel(machine: Machine, id: SlotId): string {
  return machine.feeders.flatMap((feeder) => feeder.slots).find((slot) => slot.id === id)?.label ?? id;
}

function jobReport(state: SimState): Job {
  const { job, phase } = state;
  const share = printedShare(state);
  const preparingMs = phase.kind === "preparing" ? msLeftInPhase(state) : 0;
  return {
    name: job.name,
    progressPct: Math.floor(share * 1000) / 10,
    layer: {
      current: phase.kind === "preparing" ? 0 : Math.min(job.layers, Math.floor(share * job.layers) + 1),
      total: job.layers,
    },
    remainingSeconds: Math.ceil((preparingMs + job.printMs - printedMs(state)) / 1000),
    usesSlots: job.uses.map((use) => use.slot),
  };
}

function loadedSlot(machine: Machine, state: SimState, tool: Tool["id"]): SlotId | null {
  const { job, phase } = state;
  const ownSpool = machine.feeders.find((feeder) => isOwnSpool(feeder, tool))?.slots[0];
  if (ownSpool) return ownSpool.filament && ownSpool.id;

  if (phase.kind !== "printing" && phase.kind !== "paused") return null;
  const uses = job.uses.filter((use) => use.tool === tool);
  if (phase.kind === "paused" && uses.some((use) => use.slot === phase.slot)) return phase.slot;
  // A nozzle shared by several slots goes through all of them once per layer.
  const layerShare = (printedShare(state) * job.layers) % 1;
  return uses[Math.floor(layerShare * uses.length)]?.slot ?? null;
}

/** A spool on a holder stays in its toolhead between jobs. An AMS or ACE pulls filament back. */
function isOwnSpool(feeder: Feeder, tool: Tool["id"]): boolean {
  return feeder.kind === "spool-holder" && feeder.slots.some((slot) => slot.reaches.includes(tool));
}

function targets(machine: Machine, { job, phase }: SimState): SimState["heat"] {
  const hot = phase.kind !== "idle" && phase.kind !== "finished";
  return {
    tools: machine.tools.map(({ id }) => (hot && job.uses.some((use) => use.tool === id) ? job.nozzleC : 0)),
    bed: hot ? job.bedC : 0,
    chamber: hot ? (machine.chamberC ?? 0) : 0,
  };
}

/** A heater that is off settles at room temperature. */
function restingTemperature(target: number): number {
  return Math.max(target, ROOM_C);
}

function approach(current: number, target: number, rate: { up: number; down: number }, ms: number): number {
  const goal = restingTemperature(target);
  return current < goal
    ? Math.min(goal, current + (rate.up * ms) / 1000)
    : Math.max(goal, current - (rate.down * ms) / 1000);
}
