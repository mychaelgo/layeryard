import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { buildApp } from "./app.ts";
import { ConfigError, ConfigFile } from "./config.ts";
import { Fleet } from "./fleet.ts";
import { Setup } from "./setup.ts";
import { Watches, blameDriver } from "./watches.ts";

// Local only until there is a login.
const HOST = "127.0.0.1";
const PORT = 4170;

const root = resolve(import.meta.dirname, "../../..");
const webRoot = resolve(root, "apps/web/dist");

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

process.on("uncaughtException", (error) => {
  if (!blameDriver(error)) fail(error.stack ?? String(error));
});

const file = await ConfigFile.open(root, process.env).catch((error: unknown) => {
  if (error instanceof ConfigError) fail(error.message);
  throw error;
});
console.log(
  file.example
    ? `There is no ${file.path} yet, so this is the example fleet. Adding a printer creates that file`
    : `Using ${file.path}`,
);

const watches = new Watches();
const fleet = new Fleet(watches);
const app = await buildApp({ fleet, setup: new Setup({ file, fleet, watches }), webRoot });
await app.listen({ host: HOST, port: PORT }).catch((error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") fail(`Port ${PORT} is in use. Is LayerYard already running?`);
  throw error;
});
console.log(`LayerYard is running at http://${HOST}:${PORT}`);
if (!existsSync(webRoot)) console.log("The web app is not built yet. Run npm run build, then start the server again.");

// Only once the port is ours. A second LayerYard must not take the one connection a printer allows.
fleet.sync(file.printers);

for (const name of ["SIGINT", "SIGTERM"] as const) {
  // Only once, so a second signal ends the process even if something is stuck.
  process.once(name, async () => {
    console.log("Stopping");
    await Promise.all([watches.close(), app.close()]);
    console.log("Stopped");
  });
}
