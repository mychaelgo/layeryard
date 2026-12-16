import { isDeepStrictEqual } from "node:util";
import {
  type CatalogId,
  type CheckResponse,
  NewPrinter,
  PrinterChange,
  PrinterConfig,
  PrinterId,
  type PrinterSetup,
  type ProblemResponse,
  type SetupResponse,
  catalog,
} from "@layeryard/core";
import { ConnectionCheck } from "./check.ts";
import type { ConfigFile } from "./config.ts";
import { type Fleet, modelName } from "./fleet.ts";
import { type Watches, addressOf } from "./watches.ts";

/** A request LayerYard will not carry out. Its message is for the owner and never holds an access code or a key. */
export class Problem extends Error {
  readonly status: 400 | 404 | 409;
  readonly fields: ProblemResponse["fields"];

  constructor(status: 400 | 404 | 409, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

/** Adds, changes and removes printers. The file is saved first, then the fleet follows it. */
export class Setup {
  readonly #file: ConfigFile;
  readonly #fleet: Fleet;
  readonly #check: ConnectionCheck;
  #lastWrite: Promise<unknown> = Promise.resolve();

  constructor(args: { file: ConfigFile; fleet: Fleet; watches: Watches; checkMs?: number }) {
    this.#file = args.file;
    this.#fleet = args.fleet;
    this.#check = new ConnectionCheck({ watches: args.watches, fleet: args.fleet, limitMs: args.checkMs ?? 15_000 });
  }

  read(): SetupResponse {
    return { example: this.#file.example, printers: this.#file.printers.map(toSetup) };
  }

  /** `gone` aborts when nobody waits for the answer any more. */
  async check(body: unknown, gone: AbortSignal): Promise<CheckResponse> {
    const config = toConfig(PrinterId.parse("check"), parseNew(body));
    const answer = this.#check.run(config, this.#atAddress(config, null), gone);
    if (!answer) throw new Problem(409, "LayerYard is already checking a printer. Wait until that check is done.");
    return answer;
  }

  async add(body: unknown): Promise<PrinterSetup> {
    const wanted = parseNew(body);
    return this.#inTurn(async () => {
      const taken = this.#file.example ? [] : this.#file.printers.map((printer) => printer.id);
      const id = freeId(wanted.name, taken);
      this.#refuseTaken(toConfig(id, wanted));
      await this.#file.save((entries) => [...entries, toEntry(id, wanted)]);
      return this.#follow(id);
    });
  }

  async change(id: string, body: unknown): Promise<PrinterSetup> {
    return this.#inTurn(async () => {
      const current = this.#own(id);
      const change = parseChange(current, body);
      const next = PrinterConfig.parse({ ...current, ...change });
      if (addressOf(next) !== addressOf(current)) this.#refuseTaken(next);
      if (!isDeepStrictEqual(next, current)) {
        await this.#file.save((entries) => entries.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)));
      }
      return this.#follow(current.id);
    });
  }

  async remove(id: string): Promise<void> {
    return this.#inTurn(async () => {
      this.#own(id);
      await this.#file.save((entries) => entries.filter((entry) => entry.id !== id));
      this.#fleet.sync(this.#file.printers);
    });
  }

  /** Two changes at once would each start from the same file, and one would be lost. */
  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.#lastWrite.then(work);
    this.#lastWrite = turn.catch(() => {});
    return turn;
  }

  #follow(id: PrinterId): PrinterSetup {
    const saved = this.#file.printers.find((printer) => printer.id === id);
    if (!saved) throw new Error(`The saved file does not hold ${id}`);
    this.#check.letGoOf(addressOf(saved));
    this.#fleet.sync(this.#file.printers);
    return toSetup(saved);
  }

  #own(id: string): PrinterConfig {
    const printer = this.#file.printers.find((printer) => printer.id === id);
    if (!printer) throw new Problem(404, "LayerYard has no such printer. It may have been removed.");
    if (this.#file.example) {
      throw new Problem(
        409,
        `${printer.name} is an example and cannot be changed. The examples go away when you add your first printer.`,
      );
    }
    return printer;
  }

  #atAddress(config: PrinterConfig, except: PrinterId | null): PrinterConfig | null {
    const address = addressOf(config);
    if (address === null) return null;
    return this.#file.printers.find((other) => addressOf(other) === address && other.id !== except) ?? null;
  }

  #refuseTaken(config: PrinterConfig): void {
    const other = this.#atAddress(config, config.id);
    if (!other) return;
    const message = `${other.name} already uses this address`;
    throw new Problem(409, message, { host: message });
  }
}

const fullName = (id: CatalogId): string => `${catalog[id].brand} ${catalog[id].model}`;

/** What goes in the file. It leaves defaults out, as a person writing it by hand would. */
function toEntry(id: PrinterId, { catalogId, name, ...connection }: NewPrinter) {
  return { id, name, driver: catalog[catalogId].driver, model: fullName(catalogId), ...connection };
}

const toConfig = (id: PrinterId, printer: NewPrinter): PrinterConfig => PrinterConfig.parse(toEntry(id, printer));

function toSetup(config: PrinterConfig): PrinterSetup {
  const ids = Object.keys(catalog) as CatalogId[];
  return {
    id: config.id,
    name: config.name,
    catalogId: ids.find((id) => catalog[id].driver === config.driver && fullName(id) === config.model) ?? null,
    model: modelName(config),
    host: "host" in config ? config.host : null,
    serialEnding: "serial" in config ? endingOf(config.serial) : null,
  };
}

/** Four characters of a serial shorter than eight would be most of it. */
const endingOf = (serial: string): string | null => (serial.length < 8 ? null : serial.slice(-4));

function freeId(name: string, taken: string[]): PrinterId {
  const words = name
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .toLowerCase()
    .match(/[a-z0-9]+/g);
  const base = words?.join("-") ?? "printer";
  let id = base;
  for (let count = 2; taken.includes(id); count += 1) id = `${base}-${count}`;
  return PrinterId.parse(id);
}

const advice: Record<string, string> = {
  catalogId: "Choose a brand and a model from the list",
  name: "Enter a name of at most 60 characters",
  host: "Enter only the address, such as 192.168.1.20",
  serial: "Enter the serial number",
  accessCode: "Enter the access code",
};

const fieldNames: Record<keyof PrinterChange, string> = {
  name: "name",
  host: "address",
  serial: "serial number",
  accessCode: "access code",
};

function parseNew(body: unknown): NewPrinter {
  const result = NewPrinter.safeParse(body);
  if (!result.success) throw badFields(result.error);
  return result.data;
}

/** Judges a printer written by hand by what its driver takes, because it may not be in the catalog. */
function parseChange(current: PrinterConfig, body: unknown): PrinterChange {
  const result = PrinterChange.safeParse(body);
  if (!result.success) throw badFields(result.error);
  const refused: Record<string, string> = {};
  for (const name of Object.keys(body as object)) {
    if (!Object.hasOwn(fieldNames, name)) refused[name] = "This cannot be changed here";
    else if (!(name in current)) refused[name] = `${modelName(current)} has no ${fieldNames[name as keyof PrinterChange]}`;
  }
  const [first] = Object.values(refused);
  if (first) throw new Problem(400, first, refused);
  return result.data;
}

/** Says what to enter instead of passing on the parser's words, which are written for programmers. */
function badFields(error: { issues: { path: PropertyKey[] }[] }): Problem {
  const names = new Set(error.issues.flatMap((issue) => (issue.path.length > 0 ? [String(issue.path[0])] : [])));
  if (names.size === 0) return new Problem(400, "Send the printer's settings as a JSON object");
  const fields = Object.fromEntries([...names].map((name) => [name, advice[name] ?? "Check this value"]));
  return new Problem(400, Object.values(fields).join(". "), fields);
}
