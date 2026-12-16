// Used by all three network drivers. Printers send the same field as a number in one message and as text in the
// next, so a field that cannot be read becomes null and the rest of the message still counts.
import { z } from "zod";
import type { Temperature } from "@layeryard/core";

export const looseNumber = z
  .union([z.number(), z.string().trim().regex(/^-?\d+(\.\d+)?$/).transform(Number)])
  .nullish()
  .transform((value) => value ?? null)
  .catch(null);

export const looseText = z
  .union([z.string(), z.number().transform(String)])
  .nullish()
  .transform((value) => value?.trim() || null)
  .catch(null);

export const JsonObject = z.record(z.string(), z.unknown());
export type JsonObject = z.infer<typeof JsonObject>;

export const looseObject = JsonObject.catch({});

/** Items that are not objects are dropped. */
export const objectList = (value: unknown): JsonObject[] =>
  Array.isArray(value) ? value.map((item) => JsonObject.safeParse(item).data).filter((item) => item !== undefined) : [];

export const looseList = z.array(z.unknown()).catch([]).transform(objectList);

export function parseJsonObject(text: string): JsonObject | null {
  try {
    return JsonObject.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
}

export const percent = (value: number): number => Math.min(100, Math.max(0, value));

/** Null when the current temperature is unknown. A missing target means the heater is off. */
export const temperature = (current: number | null, target: number | null): Temperature | null =>
  current === null ? null : { current, target: target ?? 0 };

/** Null when either number is missing or the total is zero, which printers send before they have read the file. */
export function layerOf(current: number | null, total: number | null): { current: number; total: number } | null {
  if (current === null || total === null || total < 1 || current < 0) return null;
  return { current: Math.trunc(current), total: Math.trunc(total) };
}

/** "RRGGBB" or "RRGGBBAA", with or without "#". Null for anything else. */
export function hexColor(value: unknown): string | null {
  const match = typeof value === "string" ? /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value.trim()) : null;
  return match?.[1] ? `#${match[1].toLowerCase()}` : null;
}

/** The file name a person would recognise, without its folder and print file ending. */
export function jobName(path: string | null): string {
  const name = path?.split("/").at(-1)?.replace(/(\.gcode)?\.(gcode|3mf|gco|g)$/i, "").trim();
  return name || "Unnamed print";
}
