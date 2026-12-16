import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrinterId } from "@layeryard/core";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ConfigError, ConfigFile, SaveRefused } from "../src/config.ts";

const fleetOf = (id: string) =>
  JSON.stringify({ printers: [{ id, name: "U1", driver: "simulated", model: "u1" }] });

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "layeryard-"));
});
afterEach(() => rm(root, { recursive: true }));

async function messageFor(text: string): Promise<string> {
  await writeFile(join(root, "layeryard.config.json"), text);
  const error: unknown = await ConfigFile.open(root, {}).catch((error: unknown) => error);
  if (!(error instanceof ConfigError)) throw new Error("Expected a ConfigError");
  return error.message;
}

const example = () => writeFile(join(root, "layeryard.config.example.json"), fleetOf("example"));
const ids = (file: ConfigFile) => file.printers.map((printer) => printer.id);
const add = (file: ConfigFile, id: string) =>
  file.save((entries) => [...entries, { id: PrinterId.parse(id), name: id, driver: "simulated", model: "u1" }]);

test("the example is used only until there is a real config", async () => {
  await example();
  const before = await ConfigFile.open(root, {});
  expect([ids(before), before.example]).toEqual([["example"], true]);
  await writeFile(join(root, "layeryard.config.json"), fleetOf("real"));
  const after = await ConfigFile.open(root, {});
  expect([ids(after), after.example]).toEqual([["real"], false]);
});

test("LAYERYARD_CONFIG wins, runs the example until that file exists, and needs an existing folder", async () => {
  await example();
  await writeFile(join(root, "layeryard.config.json"), fleetOf("real"));
  const path = join(root, "other.json");
  const file = await ConfigFile.open(root, { LAYERYARD_CONFIG: path });
  expect(file.example).toBe(true);
  await add(file, "first");
  expect(ids(await ConfigFile.open(root, { LAYERYARD_CONFIG: path }))).toEqual(["first"]);
  await expect(ConfigFile.open(root, { LAYERYARD_CONFIG: join(root, "gone/a.json") })).rejects.toThrow(ConfigError);
});

test("the example file is never written, even when LAYERYARD_CONFIG points to it", async () => {
  await example();
  const path = join(root, "layeryard.config.example.json");
  const file = await ConfigFile.open(root, { LAYERYARD_CONFIG: path });
  expect([ids(file), file.example]).toEqual([["example"], true]);
  await expect(add(file, "first")).rejects.toThrow(SaveRefused);
  expect(await readFile(path, "utf8")).toBe(fleetOf("example"));
});

test("saving leaves one private file behind and keeps everything written by hand", async () => {
  const path = join(root, "layeryard.config.json");
  const byHand = { id: "old", name: "Old", driver: "moonraker", model: "Voron", host: "192.0.2.10", note: "left shelf" };
  await writeFile(path, JSON.stringify({ comment: "mine", printers: [byHand] }), { mode: 0o644 });
  await add(await ConfigFile.open(root, {}), "new");

  const saved = JSON.parse(await readFile(path, "utf8"));
  expect(saved.comment).toBe("mine");
  expect(saved.printers[0]).toEqual(byHand);
  expect(saved.printers).toHaveLength(2);
  expect((await stat(path)).mode & 0o777).toBe(0o600);
  expect(await readdir(root)).toEqual(["layeryard.config.json"]);
});

test("saving through a link changes the file it points to", async () => {
  await mkdir(join(root, "elsewhere"));
  const target = join(root, "elsewhere/mine.json");
  await writeFile(target, fleetOf("real"));
  await symlink(target, join(root, "layeryard.config.json"));
  await add(await ConfigFile.open(root, {}), "new");
  expect(JSON.parse(await readFile(target, "utf8")).printers).toHaveLength(2);
});

test.each([
  ["edited", (path: string) => writeFile(path, fleetOf("edited"))],
  ["deleted", (path: string) => rm(path)],
])("a file that was %s since it was read is left alone", async (_, meddle) => {
  const path = join(root, "layeryard.config.json");
  await writeFile(path, fleetOf("real"));
  const file = await ConfigFile.open(root, {});
  await meddle(path);
  const found = await readFile(path, "utf8").catch(() => null);

  await expect(add(file, "new")).rejects.toThrow(/restart LayerYard/i);
  expect(await readFile(path, "utf8").catch(() => null)).toBe(found);
  expect(ids(file)).toEqual(["real"]);
});

test("a file that appeared while the example ran is not overwritten", async () => {
  await example();
  const file = await ConfigFile.open(root, {});
  await writeFile(join(root, "layeryard.config.json"), fleetOf("real"));
  await expect(add(file, "new")).rejects.toThrow(SaveRefused);
  expect(ids(await ConfigFile.open(root, {}))).toEqual(["real"]);
});

test.skipIf(process.getuid?.() === 0)("a failed write changes nothing", async () => {
  const path = join(root, "layeryard.config.json");
  await writeFile(path, fleetOf("real"));
  const file = await ConfigFile.open(root, {});
  await chmod(root, 0o500);
  try {
    await expect(add(file, "new")).rejects.toThrow(ConfigError);
  } finally {
    await chmod(root, 0o700);
  }
  expect(ids(file)).toEqual(["real"]);
  expect(await readFile(path, "utf8")).toBe(fleetOf("real"));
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
