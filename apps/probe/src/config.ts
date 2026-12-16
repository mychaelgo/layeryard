import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Config } from "@layeryard/core";

/** Its message is safe to print. It never quotes a value from the file. */
export class ConfigError extends Error {}

export async function readConfig(root: string, env: NodeJS.ProcessEnv): Promise<Config> {
  const path = resolve(env.LAYERYARD_CONFIG || resolve(root, "layeryard.config.json"));
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch {
    throw new ConfigError(
      `Cannot read ${path}. Copy layeryard.config.example.json to layeryard.config.json and add your printers.`,
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    // The parser's own message can quote the file, access codes included.
    throw new ConfigError(`${path} is not valid JSON. Look for a missing comma or quote.`);
  }

  const result = Config.safeParse(json);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => `  ${issue.path.join(".") || "the whole file"}: ${issue.message}`);
  throw new ConfigError([`${path} has a problem`, ...problems].join("\n"));
}
