import {
  type CatalogId,
  type CheckResponse,
  NewPrinter,
  PrinterChange,
  type PrinterSetup,
  type ProblemResponse,
  catalog,
} from "@layeryard/core";
import { asSentence } from "./words.ts";

export type Field = "name" | "host" | "accessCode" | "serial";
export type Values = Record<Field, string>;
export type Errors = Partial<Record<Field, string>>;

/** In the order they are asked. */
const FIELDS: Record<Field, { label: string; missing: string }> = {
  name: { label: "Name", missing: "Enter a name." },
  host: { label: "Printer address", missing: "Enter the printer address." },
  accessCode: { label: "Access code", missing: "Enter the access code." },
  serial: { label: "Serial number", missing: "Enter the serial number." },
};
const ALL = Object.keys(FIELDS) as Field[];

export const labelOf = (field: Field) => FIELDS[field].label;

export const catalogEntries = Object.entries(catalog).map(([id, entry]) => ({ id: id as CatalogId, ...entry }));
export const brands = [...new Set(catalogEntries.map(({ brand }) => brand))];

/** The fields one model needs, read from the schema the server checks against. */
export function fieldsOf(catalogId: CatalogId): Field[] {
  const option = NewPrinter.options.find((each) => each.shape.catalogId.value === catalogId);
  return ALL.filter((field) => option && field in option.shape);
}

/** What can be changed later. A printer that is not in the catalog has only what the server says it has. */
export function editableFieldsOf({ catalogId, host }: PrinterSetup): Field[] {
  if (catalogId) return fieldsOf(catalogId);
  return host === null ? ["name"] : ["name", "host"];
}

export type Form = {
  brand: string | null;
  catalogId: CatalogId | null;
  values: Values;
  errors: Errors;
  /** What the server refused, in its words. */
  problem: string | null;
  step:
    | { kind: "editing" }
    | { kind: "checking"; printer: NewPrinter }
    | { kind: "checked"; result: CheckResponse }
    | { kind: "saving" };
};

export type FormEvent =
  | { kind: "brand"; brand: string }
  | { kind: "model"; catalogId: CatalogId; name: string }
  | { kind: "type"; field: Field; value: string }
  | { kind: "invalid"; errors: Errors }
  | { kind: "check"; printer: NewPrinter }
  | { kind: "stop" }
  | { kind: "checked"; result: CheckResponse }
  | { kind: "save" }
  | { kind: "refused"; problem: ProblemResponse };

export const emptyForm: Form = {
  brand: null,
  catalogId: null,
  values: { name: "", host: "", accessCode: "", serial: "" },
  errors: {},
  problem: null,
  step: { kind: "editing" },
};

export function nextForm(form: Form, event: FormEvent): Form {
  const editing = { ...form, problem: null, step: { kind: "editing" } } as const;
  switch (event.kind) {
    case "brand":
      return { ...editing, brand: event.brand, catalogId: null, errors: {} };
    case "model":
      return { ...editing, catalogId: event.catalogId, values: { ...form.values, name: event.name }, errors: {} };
    case "type": {
      const { [event.field]: _, ...errors } = form.errors;
      const values = { ...form.values, [event.field]: event.value };
      // A check says nothing about the name, so renaming keeps its result.
      return event.field === "name" ? { ...form, values, errors } : { ...editing, values, errors };
    }
    case "invalid":
      return { ...editing, errors: event.errors };
    case "check":
      return { ...editing, errors: {}, step: { kind: "checking", printer: event.printer } };
    case "stop":
      return editing;
    case "checked":
      return { ...editing, step: { kind: "checked", result: event.result } };
    case "save":
      return { ...editing, errors: {}, step: { kind: "saving" } };
    case "refused": {
      const problem = asSentence(event.problem.error);
      const errors = knownErrors(event.problem);
      // The server often says the same thing about the request and the field. Once is enough.
      return { ...editing, problem: Object.values(errors).includes(problem) ? null : problem, errors };
    }
  }
}

function knownErrors({ fields = {} }: ProblemResponse): Errors {
  return Object.fromEntries(ALL.flatMap((field) => (fields[field] ? [[field, asSentence(fields[field])]] : [])));
}

/** The model's own name, with a number when another printer already has it. */
export function suggestName(model: string, taken: readonly string[]): string {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  for (let number = 1; ; number += 1) {
    const name = number === 1 ? model : `${model} ${number}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

type Read<T> = { ok: true; value: T } | { ok: false; errors: Errors };
type Issues = { issues: readonly { code: string; path: PropertyKey[]; message: string }[] };

export function readNewPrinter(catalogId: CatalogId, values: Values): Read<NewPrinter> {
  const fields = fieldsOf(catalogId);
  const parsed = NewPrinter.safeParse({ catalogId, ...Object.fromEntries(fields.map((field) => [field, values[field]])) });
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, errors: errorsIn(parsed.error, values) };
}

/** Only what the person changed. An empty code or serial keeps the saved one, so it is left out. */
export function readChange(printer: PrinterSetup, values: Values): Read<PrinterChange> {
  const saved: Values = { name: printer.name, host: printer.host ?? "", accessCode: "", serial: "" };
  const changed = editableFieldsOf(printer).filter((field) => values[field].trim() !== saved[field]);
  const parsed = PrinterChange.safeParse(Object.fromEntries(changed.map((field) => [field, values[field]])));
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, errors: errorsIn(parsed.error, values) };
}

function errorsIn({ issues }: Issues, values: Values): Errors {
  const errors: Errors = {};
  for (const { code, path, message } of issues) {
    const field = ALL.find((each) => each === path[0]);
    if (!field || errors[field]) continue;
    if (values[field].trim() === "") errors[field] = FIELDS[field].missing;
    else errors[field] = code === "too_big" ? "Use 60 characters or fewer." : `${message}.`;
  }
  return errors;
}
