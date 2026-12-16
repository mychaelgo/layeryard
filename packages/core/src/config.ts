import { z } from "zod";
import { PrinterId } from "./printer.ts";

const common = { id: PrinterId, name: z.string().min(1) };
const host = z.string().min(1);

export const PrinterConfig = z.discriminatedUnion("driver", [
  z.object({ ...common, driver: z.literal("simulated"), model: z.enum(["x2d", "u1", "kobra-x"]) }),
  z.object({
    ...common,
    driver: z.literal("moonraker"),
    model: z.string().min(1),
    host,
    port: z.number().int().default(7125),
    apiKey: z.string().optional(),
  }),
  z.object({
    ...common,
    driver: z.literal("bambu-lan"),
    model: z.string().min(1),
    host,
    serial: z.string().min(1),
    accessCode: z.string().min(1),
  }),
  z.object({ ...common, driver: z.literal("kobra-lan"), model: z.string().min(1), host }),
]);
export type PrinterConfig = z.infer<typeof PrinterConfig>;
export type DriverName = PrinterConfig["driver"];
export type ConfigFor<D extends DriverName> = Extract<PrinterConfig, { driver: D }>;

export const Config = z.object({
  printers: z.array(PrinterConfig).refine((list) => new Set(list.map((p) => p.id)).size === list.length, {
    message: "Two printers share the same id",
  }),
});
export type Config = z.infer<typeof Config>;
