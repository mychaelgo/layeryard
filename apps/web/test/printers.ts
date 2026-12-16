import { FleetMessage, type Printer } from "@layeryard/core";

type Raw = (typeof FleetMessage)["_zod"]["input"]["printers"][number];
type RawReport = NonNullable<Raw["report"]>;
type RawActivity = RawReport["activity"];
type RawJob = Extract<RawActivity, { kind: "printing" }>["job"];

/** 13:08 in Jakarta, where every expected clock time in these tests is read. */
export const NOW = Date.parse("2026-12-16T06:08:00Z");
export const ZONE = "Asia/Jakarta";
export const MINUTE = 60_000;

export const job = (more: Partial<RawJob> = {}): RawJob => ({
  name: "Cable clip x24",
  progressPct: 47,
  layer: { current: 112, total: 240 },
  remainingSeconds: 72 * 60,
  usesSlots: [],
  ...more,
});

export const report = (activity: RawActivity, more: Partial<RawReport> = {}): RawReport => ({
  activity,
  tools: [
    {
      id: "n",
      label: "Nozzle",
      nozzleDiameterMm: 0.4,
      temperature: { current: 220, target: 220 },
      loadedSlot: null,
    },
  ],
  feeders: [],
  bed: { current: 60, target: 60 },
  chamber: null,
  firmware: null,
  ...more,
});

export function printer(name: string, more: Partial<Raw> = {}): Printer {
  const raw: Raw = {
    id: name.toLowerCase().replaceAll(" ", "-"),
    name,
    model: name,
    connection: { kind: "online" },
    report: null,
    reportedAt: more.report ? new Date(NOW).toISOString() : null,
    ...more,
  };
  const [parsed] = FleetMessage.parse({ kind: "fleet", printers: [raw] }).printers;
  if (!parsed) throw new Error("The message lost its printer");
  return parsed;
}

export const doing = (name: string, activity: RawActivity) => printer(name, { report: report(activity) });
export const idle = (name: string) => doing(name, { kind: "idle" });
export const printing = (name: string, minutesLeft: number | null) =>
  doing(name, { kind: "printing", job: job({ remainingSeconds: minutesLeft === null ? null : minutesLeft * 60 }) });
export const paused = (name: string) => doing(name, { kind: "paused", reason: null, job: job() });
export const failed = (name: string) => doing(name, { kind: "failed", reason: "Nozzle jam", job: null });
export const finished = (name: string) => doing(name, { kind: "finished", job: job() });
export const offline = (name: string, last: Raw["report"] = null) =>
  printer(name, {
    connection: { kind: "offline", since: "2026-12-16T06:00:00Z", reason: "No answer" },
    report: last,
  });

/** Times are joined with no-break spaces so they never wrap. Tests read better without them. */
export const plain = (text: string | null | undefined) => text?.replaceAll(" ", " ");
