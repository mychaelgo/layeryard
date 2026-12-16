import { z } from "zod";
import type { DriverName } from "./config.ts";
import { PrinterId, PrinterReport } from "./printer.ts";

type Entry = {
  brand: string;
  model: string;
  driver: Exclude<DriverName, "simulated">;
  /** What to do at the printer before adding it. Null when there is nothing to change. */
  before: string | null;
};

/** The printers a person can add. Adding a model that speaks a known protocol is one entry here. */
export const catalog = {
  "snapmaker-u1": { brand: "Snapmaker", model: "U1", driver: "moonraker", before: null },
  "bambu-x2d": {
    brand: "Bambu Lab",
    model: "X2D",
    driver: "bambu-lan",
    before: "Find the access code and the serial number on the printer's screen.",
  },
  "anycubic-kobra-x": {
    brand: "Anycubic",
    model: "Kobra X",
    driver: "kobra-lan",
    before:
      "Turn on LAN mode on the printer. That disconnects it from the Anycubic cloud and from your account there. Close Anycubic Slicer Next, because the printer accepts one program at a time.",
  },
} as const satisfies Record<string, Entry>;
export type CatalogId = keyof typeof catalog;

const common = { name: z.string().trim().min(1).max(60) };
const host = z
  .string()
  .trim()
  .regex(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i, "Enter only the address, such as 192.168.1.20");
const serial = z.string().trim().min(1);
const accessCode = z.string().trim().min(1);

/** What the interface sends to add a printer or to check the connection first. */
export const NewPrinter = z.discriminatedUnion("catalogId", [
  z.object({ ...common, catalogId: z.literal("snapmaker-u1"), host }),
  z.object({ ...common, catalogId: z.literal("bambu-x2d"), host, serial, accessCode }),
  z.object({ ...common, catalogId: z.literal("anycubic-kobra-x"), host }),
]);
export type NewPrinter = z.infer<typeof NewPrinter>;

/** Brand and model never change. A field left out keeps its value, so a secret is never sent back to be edited. */
export const PrinterChange = z.object({
  name: common.name.optional(),
  host: host.optional(),
  serial: serial.optional(),
  accessCode: accessCode.optional(),
});
export type PrinterChange = z.infer<typeof PrinterChange>;

/** A configured printer as the interface may see it. It never holds an access code, a key or a whole serial. */
export const PrinterSetup = z.object({
  id: PrinterId,
  name: z.string(),
  /** Null for a simulated printer and for one written by hand that is not in the catalog. */
  catalogId: z.enum(Object.keys(catalog) as [CatalogId, ...CatalogId[]]).nullable(),
  model: z.string(),
  host: z.string().nullable(),
  serialEnding: z.string().nullable(),
});
export type PrinterSetup = z.infer<typeof PrinterSetup>;

export const SetupResponse = z.object({
  /** True while no printer was ever added, so the fleet is the example one. */
  example: z.boolean(),
  printers: z.array(PrinterSetup),
});
export type SetupResponse = z.infer<typeof SetupResponse>;

export const CheckResponse = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ok"), report: PrinterReport }),
  z.object({ kind: z.literal("failed"), reason: z.string() }),
]);
export type CheckResponse = z.infer<typeof CheckResponse>;

/** Every refused request. `fields` names the inputs to fix, keyed by field name. */
export const ProblemResponse = z.object({ error: z.string(), fields: z.record(z.string(), z.string()).optional() });
export type ProblemResponse = z.infer<typeof ProblemResponse>;
