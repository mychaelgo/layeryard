import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Config } from "@layeryard/core";

/** Its message is safe to show. It never quotes a value from the file. */
export class ConfigError extends Error {}

export async function findConfig(root: string, env: NodeJS.ProcessEnv): Promise<{ path: string; config: Config }> {
  if (env.LAYERYARD_CONFIG) {
    const path = resolve(env.LAYERYARD_CONFIG);
    const text = await readIfPresent(path);
    if (text === null) throw new ConfigError(`LAYERYARD_CONFIG points to ${path}, but there is no file there`);
    return { path, config: parseConfig(path, text) };
  }
  for (const name of ["layeryard.config.json", "layeryard.config.example.json"]) {
    const path = resolve(root, name);
    const text = await readIfPresent(path);
    if (text !== null) return { path, config: parseConfig(path, text) };
  }
  throw new ConfigError(`There is no layeryard.config.json in ${root}`);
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
