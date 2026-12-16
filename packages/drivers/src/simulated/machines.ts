import { type ConfigFor, type Feeder, type SlotId, SlotId as slotId, type Tool, type ToolId, ToolId as toolId } from "@layeryard/core";

export const MINUTE = 60_000;

export type SimJob = {
  name: string;
  printMs: number;
  layers: number;
  nozzleC: number;
  bedC: number;
  /** `pct` is the share of a full spool the whole job takes from the slot. */
  uses: { slot: SlotId; tool: ToolId; pct: number }[];
};

export type Phase =
  | { kind: "idle"; ms: number }
  | { kind: "preparing"; ms: number }
  | { kind: "printing"; printedMs: number }
  | { kind: "paused"; printedMs: number; slot: SlotId; ms: number }
  | { kind: "finished"; ms: number };

export type Machine = {
  tools: Pick<Tool, "id" | "label" | "nozzleDiameterMm">[];
  /** Spool amounts here are the ones at startup. */
  feeders: Feeder[];
  /** Null when the machine does not report a chamber temperature. */
  chamberC: number | null;
  jobs: [SimJob, ...SimJob[]];
  start: Phase;
};

const tool = (id: string, label: string): Machine["tools"][number] => ({
  id: toolId.parse(id),
  label,
  nozzleDiameterMm: 0.4,
});

const use = (slot: string, tool: string, pct: number): SimJob["uses"][number] => ({
  slot: slotId.parse(slot),
  tool: toolId.parse(tool),
  pct,
});

const bothNozzles = [toolId.parse("left"), toolId.parse("right")];
const kobraNozzle = [toolId.parse("nozzle")];

const spoolHolder = (number: number, filament: Feeder["slots"][number]["filament"]): Feeder => ({
  id: `holder-${number}`,
  kind: "spool-holder",
  label: `Spool holder ${number}`,
  humidityPct: null,
  slots: [{ id: slotId.parse(`spool-${number}`), label: `T${number}`, filament, reaches: [toolId.parse(`t${number}`)] }],
});

export const machines: Record<ConfigFor<"simulated">["model"], Machine> = {
  x2d: {
    tools: [tool("left", "Left nozzle"), tool("right", "Right nozzle")],
    feeders: [
      {
        id: "ams-a",
        kind: "ams",
        label: "AMS A",
        humidityPct: 24,
        slots: [
          {
            id: slotId.parse("a1"),
            label: "A1",
            filament: { material: "PETG", name: "PETG HF Black", colors: ["#1c1d1f"], remainingPct: 62 },
            reaches: bothNozzles,
          },
          {
            id: slotId.parse("a2"),
            label: "A2",
            filament: { material: "PLA", name: "PLA Basic Jade White", colors: ["#f7f7f2"], remainingPct: 88 },
            reaches: bothNozzles,
          },
          {
            id: slotId.parse("a3"),
            label: "A3",
            filament: {
              material: "PLA",
              name: "PLA Silk Dawn",
              colors: ["#e05a7a", "#f2a65a", "#5b6fc4"],
              remainingPct: 41,
            },
            reaches: bothNozzles,
          },
          { id: slotId.parse("a4"), label: "A4", filament: null, reaches: bothNozzles },
        ],
      },
    ],
    chamberC: 45,
    jobs: [
      {
        name: "Camera bracket",
        printMs: 96 * MINUTE,
        layers: 180,
        nozzleC: 245,
        bedC: 70,
        uses: [use("a1", "left", 14), use("a2", "right", 3)],
      },
      {
        name: "Twisted vase",
        printMs: 48 * MINUTE,
        layers: 310,
        nozzleC: 220,
        bedC: 60,
        uses: [use("a3", "right", 11)],
      },
    ],
    start: { kind: "printing", printedMs: 91 * MINUTE },
  },

  u1: {
    tools: [tool("t1", "T1"), tool("t2", "T2"), tool("t3", "T3"), tool("t4", "T4")],
    feeders: [
      spoolHolder(1, { material: "PLA", name: "Orange", colors: ["#f26b21"], remainingPct: 74 }),
      spoolHolder(2, { material: "PLA", name: "Matte white", colors: ["#f2f0ea"], remainingPct: 53 }),
      spoolHolder(3, { material: "PLA", name: null, colors: ["#23262b"], remainingPct: null }),
      spoolHolder(4, {
        material: "PLA",
        name: "Silk green and gold",
        colors: ["#2f8f5b", "#d9b23c"],
        remainingPct: 35,
      }),
    ],
    chamberC: null,
    jobs: [
      {
        name: "Cable clip x24",
        printMs: 135 * MINUTE,
        layers: 240,
        nozzleC: 220,
        bedC: 60,
        uses: [use("spool-1", "t1", 9), use("spool-2", "t2", 6), use("spool-3", "t3", 4)],
      },
      {
        name: "Articulated gecko",
        printMs: 70 * MINUTE,
        layers: 95,
        nozzleC: 220,
        bedC: 60,
        uses: [use("spool-4", "t4", 8), use("spool-3", "t3", 1)],
      },
    ],
    start: { kind: "printing", printedMs: 63 * MINUTE },
  },

  "kobra-x": {
    tools: [tool("nozzle", "Nozzle")],
    feeders: [
      {
        id: "ace",
        kind: "ace",
        label: "ACE",
        humidityPct: 31,
        slots: [
          {
            id: slotId.parse("ace-1"),
            label: "1",
            filament: { material: "PLA", name: "Red", colors: ["#c8102e"], remainingPct: 12 },
            reaches: kobraNozzle,
          },
          {
            id: slotId.parse("ace-2"),
            label: "2",
            filament: { material: "PLA", name: "Cream", colors: ["#f3e9d2"], remainingPct: 67 },
            reaches: kobraNozzle,
          },
          {
            id: slotId.parse("ace-3"),
            label: "3",
            filament: { material: "PLA", name: "Navy", colors: ["#1b2a4a"], remainingPct: 80 },
            reaches: kobraNozzle,
          },
          {
            id: slotId.parse("ace-4"),
            label: "4",
            filament: { material: "PETG", name: "Yellow", colors: ["#f5c400"], remainingPct: 29 },
            reaches: kobraNozzle,
          },
        ],
      },
    ],
    chamberC: null,
    jobs: [
      {
        name: "Shop sign",
        printMs: 110 * MINUTE,
        layers: 150,
        nozzleC: 215,
        bedC: 60,
        uses: [use("ace-1", "nozzle", 20), use("ace-2", "nozzle", 10)],
      },
      {
        name: "Drawer divider x4",
        printMs: 82 * MINUTE,
        layers: 200,
        nozzleC: 215,
        bedC: 60,
        uses: [use("ace-3", "nozzle", 18)],
      },
    ],
    // 12 of the 20 percent the job needs from slot 1 is gone after 66 of 110 minutes.
    start: { kind: "paused", printedMs: 66 * MINUTE, slot: slotId.parse("ace-1"), ms: 0 },
  },
};
