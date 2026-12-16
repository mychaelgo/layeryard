import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ConfigError, findConfig } from "../src/config.ts";

const fleetOf = (id: string) =>
  JSON.stringify({ printers: [{ id, name: "U1", driver: "simulated", model: "u1" }] });

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "layeryard-"));
});
afterEach(() => rm(root, { recursive: true }));

async function messageFor(text: string): Promise<string> {
  await writeFile(join(root, "layeryard.config.json"), text);
  const error: unknown = await findConfig(root, {}).catch((error: unknown) => error);
  if (!(error instanceof ConfigError)) throw new Error("Expected a ConfigError");
  return error.message;
}

test("the example is used only until there is a real config", async () => {
  await writeFile(join(root, "layeryard.config.example.json"), fleetOf("example"));
  expect((await findConfig(root, {})).config.printers[0]?.id).toBe("example");
  await writeFile(join(root, "layeryard.config.json"), fleetOf("real"));
  expect((await findConfig(root, {})).config.printers[0]?.id).toBe("real");
});

test("LAYERYARD_CONFIG wins, and a wrong path is an error instead of the example", async () => {
  await writeFile(join(root, "layeryard.config.example.json"), fleetOf("example"));
  await writeFile(join(root, "other.json"), fleetOf("other"));
  const { config } = await findConfig(root, { LAYERYARD_CONFIG: join(root, "other.json") });
  expect(config.printers[0]?.id).toBe("other");
  await expect(findConfig(root, { LAYERYARD_CONFIG: join(root, "gone.json") })).rejects.toThrow(ConfigError);
});

test("an invalid config names the field and keeps secrets out of the message", async () => {
  const message = await messageFor(
    JSON.stringify({
      printers: [
        { id: "x2d", name: "X2D", driver: "bambu-lan", model: "X2D", host: "10.0.0.5", accessCode: "s3cret-code" },
        { id: "u1", name: "U1", driver: "moonraker", model: "U1", host: "10.0.0.6", port: "x", apiKey: "s3cret-key" },
      ],
    }),
  );
  expect(message).toContain("printers[0].serial");
  expect(message).toContain("printers[1].port");
  expect(message).not.toContain("s3cret");
});

test.each(['{"accessCode": s3cret}', '{"accessCode": "s3cret",}', '"s3cret', "s3cret"])(
  "broken JSON never quotes the file: %s",
  async (text) => {
    const message = await messageFor(text);
    expect(message).toContain("is not valid JSON");
    expect(message).not.toContain("s3cret");
  },
);
