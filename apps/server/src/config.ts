import { existsSync } from "node:fs";
import { mkdtemp, open, readFile, realpath, rename, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { Config, type PrinterId } from "@layeryard/core";

const CONFIG_NAME = "layeryard.config.json";
const EXAMPLE_NAME = "layeryard.config.example.json";

/** Its message is safe to show. It never quotes a value from the file. */
export class ConfigError extends Error {}

/** The file is fine, but saving over it would lose something. Its message is safe to show too. */
export class SaveRefused extends Error {}

/** A printer as the file spells it, with fields LayerYard does not know and without the defaults it fills in. */
type Entry = { id: PrinterId } & Record<string, unknown>;
type Document = { printers: Entry[] } & Record<string, unknown>;

/** The printers LayerYard runs, and the only writer of the file that lists them. Callers save one at a time. */
export class ConfigFile {
  readonly path: string;
  readonly #examplePath: string;
  #config: Config;
  #document: Document;
  /** What the file held when it was last read or written. Null while there is no file. */
  #text: string | null;

  private constructor(args: { path: string; examplePath: string; text: string | null; config: Config }) {
    this.path = args.path;
    this.#examplePath = args.examplePath;
    this.#text = args.text;
    this.#config = args.config;
    this.#document = args.text === null ? { printers: [] } : JSON.parse(args.text);
  }

  static async open(root: string, env: NodeJS.ProcessEnv): Promise<ConfigFile> {
    const examplePath = await followLinks(resolve(root, EXAMPLE_NAME));
    const path = await followLinks(resolve(env.LAYERYARD_CONFIG || resolve(root, CONFIG_NAME)));
    if (!existsSync(dirname(path))) {
      throw new ConfigError(`LAYERYARD_CONFIG points to ${path}, but that folder does not exist`);
    }
    const text = path === examplePath ? null : await readIfPresent(path);
    if (text !== null) return new ConfigFile({ path, examplePath, text, config: parseConfig(path, text) });

    const example = await readIfPresent(examplePath);
    if (example === null) throw new ConfigError(`There is no ${path}, and no ${EXAMPLE_NAME} in ${root}`);
    return new ConfigFile({ path, examplePath, text, config: parseConfig(examplePath, example) });
  }

  get printers(): Config["printers"] {
    return this.#config.printers;
  }

  /** True until the first printer is saved. The printers are then the simulated ones, and not in the file. */
  get example(): boolean {
    return this.#text === null;
  }

  /** Replaces the list in the file. If this throws, the file and `printers` are as they were. */
  async save(edit: (entries: Entry[]) => Entry[]): Promise<void> {
    if (this.path === this.#examplePath) {
      throw new SaveRefused(
        `LAYERYARD_CONFIG points to ${EXAMPLE_NAME}, which LayerYard never changes. Point it to another file, then restart LayerYard.`,
      );
    }
    const document = { ...this.#document, printers: edit(this.#document.printers) };
    const text = `${JSON.stringify(document, null, 2)}\n`;
    const config = parseConfig(this.path, text);

    if ((await readIfPresent(this.path)) !== this.#text) {
      throw new SaveRefused(
        `${basename(this.path)} was changed outside LayerYard, so nothing was saved. Restart LayerYard to use the changed file, then try again.`,
      );
    }
    await replaceFile(this.path, text);
    this.#text = text;
    this.#document = document;
    this.#config = config;
  }
}

/** A reader sees the old file or the new one, never half of one. */
async function replaceFile(path: string, text: string): Promise<void> {
  let folder: string | null = null;
  try {
    folder = await mkdtemp(join(dirname(path), ".layeryard-"));
    // Git ignores this name in every folder, so a draft left by a crash cannot be committed.
    const draft = join(folder, CONFIG_NAME);
    const file = await open(draft, "wx", 0o600);
    try {
      await file.writeFile(text);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(draft, path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new ConfigError(
      `LayerYard could not save ${basename(path)} (${code}), so nothing changed. Check that it may write to that folder and that the disk is not full.`,
    );
  } finally {
    if (folder) await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

/** Saving replaces the file, so a link has to be followed first or it would be replaced instead. */
async function followLinks(path: string): Promise<string> {
  return realpath(path).catch(() => path);
}

async function readIfPresent(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return null;
    throw new ConfigError(`Cannot read ${path} (${code})`);
  }
}

function parseConfig(path: string, text: string): Config {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    // The parser's message can quote the file, access codes included, so only its position is kept.
    const position = /\(line \d+ column \d+\)/.exec(String(error))?.[0];
    throw new ConfigError([path, "is not valid JSON", position].filter(Boolean).join(" "));
  }
  const result = Config.safeParse(json);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => `  ${fieldName(issue.path)}: ${issue.message}`);
  throw new ConfigError([`${path} has a problem`, ...problems].join("\n"));
}

function fieldName(path: PropertyKey[]): string {
  if (path.length === 0) return "the whole file";
  return path.map((key) => (typeof key === "number" ? `[${key}]` : `.${String(key)}`)).join("").slice(1);
}
