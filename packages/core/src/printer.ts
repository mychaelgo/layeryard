import { z } from "zod";

export const PrinterId = z.string().regex(/^[a-z0-9][a-z0-9-]*$/).brand<"PrinterId">();
export type PrinterId = z.infer<typeof PrinterId>;

export const ToolId = z.string().min(1).brand<"ToolId">();
export type ToolId = z.infer<typeof ToolId>;

export const SlotId = z.string().min(1).brand<"SlotId">();
export type SlotId = z.infer<typeof SlotId>;

const Percent = z.number().min(0).max(100);
const Timestamp = z.iso.datetime();

export const Temperature = z.object({ current: z.number(), target: z.number() });
export type Temperature = z.infer<typeof Temperature>;

export const Filament = z.object({
  material: z.string().min(1),
  name: z.string().nullable(),
  /** One hex value for a solid filament, several for a multicolour one. */
  colors: z.array(z.string().regex(/^#[0-9a-f]{6}$/)).min(1),
  /** Null when the printer cannot measure it. */
  remainingPct: Percent.nullable(),
});
export type Filament = z.infer<typeof Filament>;

/** A place filament is loaded. It is separate from the tool that melts it. */
export const Slot = z.object({
  id: SlotId,
  label: z.string(),
  filament: Filament.nullable(),
  /** Tools this slot can reach. An ACE slot reaches one, a U1 spool exactly its own toolhead. */
  reaches: z.array(ToolId).min(1),
});
export type Slot = z.infer<typeof Slot>;

export const Feeder = z.object({
  id: z.string().min(1),
  kind: z.enum(["ams", "ace", "spool-holder"]),
  label: z.string(),
  humidityPct: Percent.nullable(),
  slots: z.array(Slot).min(1),
});
export type Feeder = z.infer<typeof Feeder>;

/** A nozzle that can extrude. The X2D has two, the U1 four, the Kobra X one. */
export const Tool = z.object({
  id: ToolId,
  label: z.string(),
  nozzleDiameterMm: z.number().positive().nullable(),
  temperature: Temperature,
  loadedSlot: SlotId.nullable(),
});
export type Tool = z.infer<typeof Tool>;

export const Job = z.object({
  name: z.string(),
  progressPct: Percent,
  layer: z.object({ current: z.number().int().min(0), total: z.number().int().positive() }).nullable(),
  remainingSeconds: z.number().int().min(0).nullable(),
  /** Empty when the printer does not say which slots the job uses. */
  usesSlots: z.array(SlotId),
});
export type Job = z.infer<typeof Job>;

export const Activity = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("idle") }),
  z.object({ kind: z.literal("preparing"), job: Job }),
  z.object({ kind: z.literal("printing"), job: Job }),
  z.object({ kind: z.literal("paused"), job: Job, reason: z.string().nullable() }),
  /** The job ended and the plate still needs clearing. */
  z.object({ kind: z.literal("finished"), job: Job }),
  z.object({ kind: z.literal("failed"), job: Job.nullable(), reason: z.string() }),
]);
export type Activity = z.infer<typeof Activity>;

/** What a driver reads from a printer. */
export const PrinterReport = z.object({
  activity: Activity,
  tools: z.array(Tool).min(1),
  feeders: z.array(Feeder),
  bed: Temperature,
  chamber: Temperature.nullable(),
  firmware: z.string().nullable(),
});
export type PrinterReport = z.infer<typeof PrinterReport>;

/** Whether LayerYard can reach the printer. It says nothing about what the printer is doing. */
export const Connection = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("connecting") }),
  z.object({ kind: z.literal("online") }),
  z.object({ kind: z.literal("offline"), since: Timestamp, reason: z.string() }),
]);
export type Connection = z.infer<typeof Connection>;

export const Printer = z.object({
  id: PrinterId,
  name: z.string().min(1),
  model: z.string().min(1),
  connection: Connection,
  /** The last report, kept while offline. Null until the first one arrives. */
  report: PrinterReport.nullable(),
  reportedAt: Timestamp.nullable(),
});
export type Printer = z.infer<typeof Printer>;

/** Sent whole over the socket on connect and after every change. */
export const FleetMessage = z.object({ kind: z.literal("fleet"), printers: z.array(Printer) });
export type FleetMessage = z.infer<typeof FleetMessage>;
