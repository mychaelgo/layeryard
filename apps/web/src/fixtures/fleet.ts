import { FleetMessage, type Printer, PrinterId } from "@layeryard/core";
import type { Link } from "../link.ts";

type RawPrinter = (typeof FleetMessage)["_zod"]["input"]["printers"][number];
type RawReport = NonNullable<RawPrinter["report"]>;
type RawActivity = RawReport["activity"];
type RawJob = Extract<RawActivity, { kind: "printing" }>["job"];
type RawFilament = NonNullable<RawReport["feeders"][number]["slots"][number]["filament"]>;

/** Fixtures stand still at this moment, so two screenshots can be compared. */
export const NOW = Date.parse("2026-12-16T06:08:00Z");

const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const minutes = (count: number) => count * 60;

function fil(material: string, name: string | null, colors: string | string[], remainingPct: number | null): RawFilament {
  return { material, name, colors: [colors].flat(), remainingPct };
}

const warm = { current: 220, target: 220 };
const cold = { current: 27, target: 0 };

const job = (name: string, more: Partial<RawJob> = {}): RawJob => ({
  name,
  progressPct: 47,
  layer: { current: 112, total: 240 },
  remainingSeconds: minutes(72),
  usesSlots: [],
  ...more,
});

type Spools = (RawFilament | null)[];
type Base = { activity: RawActivity; filaments: Spools };
type RawFeeder = RawReport["feeders"][number];

const ams = (letter: string, filaments: Spools): RawFeeder => ({
  id: `ams-${letter}`,
  kind: "ams",
  label: `AMS 2 Pro ${letter.toUpperCase()}`,
  humidityPct: 24,
  slots: filaments.map((filament, index) => ({
    id: `${letter}${index + 1}`,
    label: `${letter.toUpperCase()}${index + 1}`,
    filament,
    reaches: ["left", "right"],
  })),
});

const external = (side: "left" | "right", filament: RawFilament | null): RawFeeder => ({
  id: `holder-${side}`,
  kind: "spool-holder",
  label: side === "left" ? "Left external spool" : "Right external spool",
  humidityPct: null,
  slots: [{ id: `external-${side}`, label: "External", filament, reaches: [side] }],
});

const amsHt = (filament: RawFilament | null): RawFeeder => ({
  id: "ams-ht-a",
  kind: "ams",
  label: "AMS HT A",
  humidityPct: 12,
  slots: [{ id: "ht-a", label: "HT-A", filament, reaches: ["right"] }],
});

function x2d({ activity, filaments, more = [] }: Base & { more?: RawFeeder[] }): RawReport {
  const uses = "job" in activity ? activity.job?.usesSlots : undefined;
  return {
    activity,
    tools: [
      { id: "left", label: "Left nozzle", nozzleDiameterMm: 0.4, temperature: warm, loadedSlot: uses?.[0] ?? "a1" },
      { id: "right", label: "Right nozzle", nozzleDiameterMm: 0.4, temperature: cold, loadedSlot: null },
    ],
    feeders: [ams("a", filaments), ...more],
    bed: { current: 60, target: 60 },
    chamber: { current: 38, target: 0 },
    firmware: "01.02.00.00",
  };
}

function u1({ activity, filaments }: Base): RawReport {
  const tools = filaments.map((_, index) => `t${index + 1}`);
  return {
    activity,
    tools: tools.map((id, index) => ({
      id,
      label: `T${index + 1}`,
      nozzleDiameterMm: 0.4,
      temperature: index === 0 ? warm : cold,
      loadedSlot: filaments[index] ? `s${index + 1}` : null,
    })),
    feeders: filaments.map((filament, index) => ({
      id: `holder-${index + 1}`,
      kind: "spool-holder",
      label: `Spool holder ${index + 1}`,
      humidityPct: null,
      slots: [{ id: `s${index + 1}`, label: `T${index + 1}`, filament, reaches: [`t${index + 1}`] }],
    })),
    bed: { current: 60, target: 60 },
    chamber: null,
    firmware: "1.0.3",
  };
}

function kobra({ activity, filaments, holder, loaded = "1" }: Base & { holder?: Spools; loaded?: string }): RawReport {
  return {
    activity,
    tools: [{ id: "nozzle", label: "Nozzle", nozzleDiameterMm: 0.4, temperature: warm, loadedSlot: loaded }],
    feeders: [
      ...(holder ? [kobraHolder(holder)] : []),
      {
        id: "ace",
        kind: "ace",
        label: "ACE",
        humidityPct: 31,
        slots: filaments.map((filament, index) => ({
          id: `${index + 1}`,
          label: `${index + 1}`,
          filament,
          reaches: ["nozzle"],
        })),
      },
    ],
    bed: { current: 60, target: 60 },
    chamber: null,
    firmware: null,
  };
}

const kobraHolder = (filaments: Spools): RawFeeder => ({
  id: "holder",
  kind: "spool-holder",
  label: "Spool holder",
  humidityPct: null,
  slots: filaments.map((filament, index) => ({
    id: `spool-${index + 1}`,
    label: `${index + 1}`,
    filament,
    reaches: ["nozzle"],
  })),
});

const MODELS = { x2d: "Bambu Lab X2D", u1: "Snapmaker U1", kobra: "Anycubic Kobra X" };

function printer(id: string, name: string, model: keyof typeof MODELS, more: Partial<RawPrinter>): RawPrinter {
  return {
    id,
    name,
    model: MODELS[model],
    connection: { kind: "online" },
    report: null,
    reportedAt: more.report ? minutesAgo(0) : null,
    ...more,
  };
}

const read = (printers: RawPrinter[]): Printer[] => FleetMessage.parse({ kind: "fleet", printers }).printers;

const orange = fil("PLA", "PLA Basic Orange", "#ee6c2b", 64);
const black = fil("PETG", "PETG HF Black", "#2a2d33", 91);
const white = fil("PLA", "PLA Matte Ivory White", "#f3f3ee", 38);
const green = fil("PLA", "PLA Jade Green", "#2c9a5f", 82);
const red = fil("PLA", "PLA Red", "#c8202f", 17);
const yellow = fil("PLA", "PLA Yellow", "#f4bd2a", 55);
const blue = fil("ASA", "ASA Blue", "#3f7bf0", 70);
const unmeasured = fil("ASA", "ASA Navy", "#1b2a4a", null);
const snow = fil("PLA", "PLA Snow White", "#ffffff", 38);
const jet = fil("TPU", "TPU Jet Black", "#000000", 91);
const silk = fil("PLA", "PLA Silk Copper and Teal", ["#b5622e", "#1c8c8a"], 73);
const rainbow = fil("PLA", "PLA Rainbow", ["#d7263d", "#f2c230", "#2f7d4f", "#2a6fd6"], 46);

const LONG_NAME =
  "enclosure_corner_bracket_left_and_right_v12_final_PETG_0.2mm_0.4noz_x24_plate_3_of_7_reprint.gcode.3mf";

const pausedKobra = printer("kobra-x", "Kobra X", "kobra", {
  report: kobra({
    activity: {
      kind: "paused",
      reason: "Filament ran out in slot 2",
      job: job("Plant label set x40", {
        layer: { current: 61, total: 96 },
        progressPct: 63,
        remainingSeconds: minutes(48),
        usesSlots: ["2", "3"],
      }),
    },
    filaments: [orange, fil("PLA", "PLA Jade Green", "#2c9a5f", 0), white, null],
    loaded: "2",
  }),
});

const printingU1 = printer("u1", "U1", "u1", {
  report: u1({
    activity: {
      kind: "printing",
      job: job("Cable clip x24", { usesSlots: ["s1", "s2", "s3", "s4"] }),
    },
    filaments: [yellow, green, white, black],
  }),
});

const printingX2d = printer("x2d", "X2D", "x2d", {
  report: x2d({
    activity: {
      kind: "printing",
      job: job("Camera mount, rear", {
        layer: { current: 90, total: 410 },
        progressPct: 21,
        remainingSeconds: minutes(341),
        usesSlots: ["a3"],
      }),
    },
    filaments: [orange, black, blue, null],
  }),
});

const workshop = read([printingX2d, printingU1, pausedKobra]);

const quiet = read([
  printer("kobra-x", "Kobra X", "kobra", {
    report: kobra({ activity: { kind: "idle" }, filaments: [orange, green, white, null] }),
  }),
  printingU1,
  printingX2d,
]);

/** The ways filament units combine on a printer. */
const units = read([
  printer("holder-and-ace", "Kobra X 4", "kobra", {
    report: kobra({
      activity: { kind: "printing", job: job("Drawer divider x6") },
      holder: [unmeasured, null, red],
      filaments: [orange, fil("PLA", "PLA Snow White", "#ffffff", 100), null, black],
      loaded: "2",
    }),
  }),
  printer("ams-and-external", "X2D 2", "x2d", {
    report: x2d({
      activity: { kind: "printing", job: job("Hinge, two materials", { usesSlots: ["a1", "external-right"] }) },
      filaments: [orange, black, null, blue],
      more: [external("left", null), external("right", unmeasured)],
    }),
  }),
  printer("two-ams-and-ht", "X2D 3", "x2d", {
    report: x2d({
      activity: { kind: "printing", job: job("Planter, four colours", { usesSlots: ["a1", "a2", "b3"] }) },
      filaments: [yellow, green, white, black],
      more: [ams("b", [red, blue, silk, null]), amsHt(fil("PA6-CF", "PA6-CF Black", "#1b1b1d", 100))],
    }),
  }),
  printer("ace-alone", "Kobra X 5", "kobra", {
    report: kobra({ activity: { kind: "idle" }, filaments: [orange, green, white, yellow] }),
  }),
]);

/** One printer for each thing the screen has to be able to say. */
const everyState: { title: string; printers: Printer[] }[] = [
  { title: "Filament in one or more units", printers: units },
  {
    title: "Idle",
    printers: read([
      printer("idle", "Kobra X 2", "kobra", {
        report: kobra({ activity: { kind: "idle" }, filaments: [orange, green, white, null] }),
      }),
    ]),
  },
  {
    title: "Preparing",
    printers: read([
      printer("preparing", "U1", "u1", {
        report: {
          ...u1({
            activity: {
              kind: "preparing",
              job: job("Cable clip x24", { layer: null, progressPct: 0, remainingSeconds: minutes(152), usesSlots: ["s1"] }),
            },
            filaments: [yellow, green, white, black],
          }),
          bed: { current: 41, target: 60 },
        },
      }),
    ]),
  },
  { title: "Printing, four colours with white and black", printers: read([printingU1]) },
  {
    title: "Printing in white",
    printers: read([
      printer("white", "X2D", "x2d", {
        report: x2d({
          activity: { kind: "printing", job: job("Lamp shade", { usesSlots: ["a1"] }) },
          filaments: [snow, white, black, snow],
        }),
      }),
    ]),
  },
  {
    title: "Printing in black",
    printers: read([
      printer("black", "X2D", "x2d", {
        report: x2d({
          activity: { kind: "printing", job: job("Tripod foot x3", { usesSlots: ["a1"] }) },
          filaments: [jet, black, fil("TPU", "TPU Black", "#111111", 8), null],
        }),
      }),
    ]),
  },
  {
    title: "Printing a filament that has several colours itself",
    printers: read([
      printer("silk", "Kobra X", "kobra", {
        report: kobra({
          activity: { kind: "printing", job: job("Dragon scale vase", { layer: { current: 301, total: 380 }, usesSlots: ["1"] }) },
          filaments: [silk, rainbow, red, yellow],
        }),
      }),
    ]),
  },
  {
    title: "Layer count not known, slots not said",
    printers: read([
      printer("no-layers", "U1", "u1", {
        report: u1({
          activity: { kind: "printing", job: job("Gear, 32 teeth", { layer: null, progressPct: 58.4 }) },
          filaments: [red, unmeasured, null, null],
        }),
      }),
    ]),
  },
  {
    title: "Time left not known, very long job name",
    printers: read([
      printer("no-time", "X2D", "x2d", {
        report: x2d({
          activity: { kind: "printing", job: job(LONG_NAME, { remainingSeconds: null, usesSlots: ["a1"] }) },
          filaments: [unmeasured, fil("PA6-CF", "PA6-CF Black", "#1b1b1d", 100), null, null],
        }),
      }),
    ]),
  },
  {
    title: "Finishes tomorrow, four layers in all",
    printers: read([
      printer("flat", "Kobra X", "kobra", {
        report: kobra({
          activity: {
            kind: "printing",
            job: job("Name plate", { layer: { current: 2, total: 4 }, remainingSeconds: minutes(800), usesSlots: ["1"] }),
          },
          filaments: [red, null, null, null],
        }),
      }),
    ]),
  },
  { title: "Paused with a reason", printers: read([pausedKobra]) },
  {
    title: "Paused without a reason",
    printers: read([
      printer("paused-silent", "U1 3", "u1", {
        report: u1({
          activity: { kind: "paused", reason: null, job: job(LONG_NAME, { remainingSeconds: null, usesSlots: ["s4"] }) },
          filaments: [yellow, green, white, black],
        }),
      }),
    ]),
  },
  {
    title: "Finished, plate to clear",
    printers: read([
      printer("finished", "X2D", "x2d", {
        report: x2d({
          activity: {
            kind: "finished",
            job: job("Camera mount, rear", {
              layer: { current: 410, total: 410 },
              progressPct: 100,
              remainingSeconds: 0,
              usesSlots: ["a1", "a2"],
            }),
          },
          filaments: [orange, black, blue, null],
        }),
      }),
    ]),
  },
  {
    title: "Failed",
    printers: read([
      printer("failed", "U1 2", "u1", {
        report: u1({
          activity: {
            kind: "failed",
            reason: "Toolhead 2 did not dock",
            job: job("Cable clip x24", { layer: { current: 80, total: 240 }, usesSlots: ["s1", "s2"] }),
          },
          filaments: [yellow, green, white, black],
        }),
      }),
    ]),
  },
  {
    title: "Offline, last report 25 min old",
    printers: read([
      printer("stale", "X2D", "x2d", {
        connection: { kind: "offline", since: minutesAgo(24), reason: "No answer from 192.0.2.9" },
        report: printingX2d.report ?? null,
        reportedAt: minutesAgo(25),
      }),
    ]),
  },
  {
    title: "Offline, never reported",
    printers: read([
      printer("never", "Kobra X 3", "kobra", {
        connection: { kind: "offline", since: minutesAgo(3), reason: "The access code was refused" },
      }),
    ]),
  },
  {
    title: "Connecting to the printer",
    printers: read([printer("connecting", "X2D", "x2d", { connection: { kind: "connecting" } })]),
  },
  {
    title: "Reconnecting to the printer",
    printers: read([
      printer("reconnecting", "U1", "u1", {
        connection: { kind: "connecting" },
        report: printingU1.report ?? null,
        reportedAt: minutesAgo(4),
      }),
    ]),
  },
];

const FLEET_OF_TWELVE = ["Idle", "Printing in white", "Printing in black", "Finished, plate to clear"];

/** Twelve printers, most of them simply working. */
const twelve = [
  ...workshop,
  ...everyState.filter(({ title }) => FLEET_OF_TWELVE.includes(title)).flatMap(({ printers }) => printers),
  ...read(
    [red, blue, yellow, orange, green].map((filament, index) =>
      printer(`row-${index}`, `Kobra X ${index + 2}`, "kobra", {
        report: kobra({
          activity: {
            kind: "printing",
            job: job(`Batch ${index + 1}`, {
              layer: { current: 20 + index * 31, total: 160 },
              remainingSeconds: minutes(95 + index * 40),
              usesSlots: ["1"],
            }),
          },
          filaments: [filament, white, null, null],
        }),
      }),
    ),
  ),
];

const again = (printer: Printer): Printer => ({ ...printer, id: PrinterId.parse(`again-${printer.id}`) });

/** Names as long as the form allows, and without a space to break at. */
const longNames = read([
  printer("long-a", "Workshop-left-bench-second-shelf-Kobra-X-number-001-spare-01", "kobra", { report: pausedKobra.report ?? null }),
  printer("long-b", "x".repeat(60), "x2d", {
    report: x2d({ activity: { kind: "printing", job: job(LONG_NAME, { usesSlots: ["a1"] }) }, filaments: [orange, black, blue, null] }),
  }),
]);

/** Every filament the drawing has to stay clear in, at every amount that is easy to get wrong. */
const DRAWN: [string, RawFilament[]][] = [
  ["white", [snow]],
  ["black", [jet]],
  ["grey", [fil("PLA", "PLA Grey", "#8c9096", 50)]],
  ["blue", [blue]],
  ["two", [green, white]],
  ["three", [orange, black, snow]],
  ["four", [yellow, green, white, black]],
  ["rainbow", [rainbow]],
];
export const drawings = DRAWN.map(([name, filaments]) => {
  const at = (progressPct: number, kind: "printing" | "finished" | "failed", connection?: RawPrinter["connection"]) =>
    printer(`${name}-${progressPct}-${kind}${connection ? "-offline" : ""}`, `${name} ${progressPct}%`, "kobra", {
      ...(connection && { connection }),
      report: kobra({
        activity: {
          kind,
          reason: "Stopped",
          job: job(name, { layer: null, progressPct, usesSlots: filaments.map((_, index) => `${index + 1}`) }),
        },
        filaments,
      }),
    });
  return {
    name,
    printers: read([
      at(0, "printing"),
      at(3, "printing"),
      at(50, "printing"),
      at(99, "printing"),
      at(100, "finished"),
      at(50, "failed"),
      at(50, "printing", { kind: "offline", since: minutesAgo(4), reason: "No answer" }),
    ]),
  };
});

export type Scene = { title: string; link: Link; example?: boolean };

const live = (printers: Printer[]): Link => ({ kind: "live", printers });

export const scenes: Record<string, Scene> = {
  workshop: { title: "Three printers, one paused", link: live(workshop) },
  quiet: { title: "Nothing needs a person", link: live(quiet) },
  one: { title: "One printer", link: live(read([printingU1])) },
  two: { title: "Two printers", link: live(read([printingU1, printingX2d])) },
  twelve: { title: "Twelve printers", link: live(twelve) },
  many: { title: "Every state in one fleet", link: live(everyState.flatMap((state) => state.printers)) },
  units: { title: "Filament in one or more units", link: live(units) },
  long: { title: "The longest names", link: live(longNames) },
  twenty: { title: "Twenty printers", link: live([...twelve, ...twelve.slice(0, 8).map(again)]) },
  example: { title: "Example printers", link: live(workshop), example: true },
  empty: { title: "No printers set up", link: live([]) },
  lost: {
    title: "Server connection lost",
    link: { kind: "lost", printers: workshop, since: NOW - 4 * 60_000, why: "closed" },
  },
  connecting: { title: "Connecting to the server", link: { kind: "connecting" } },
  unreachable: { title: "Server never answered", link: { kind: "unreachable", why: "closed" } },
};

export { everyState };
