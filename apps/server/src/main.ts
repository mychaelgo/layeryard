import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { buildApp } from "./app.ts";
import { ConfigError, findConfig } from "./config.ts";
import { Fleet, blameDriver } from "./fleet.ts";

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

const { path, config } = await findConfig(root, process.env).catch((error: unknown) => {
  if (error instanceof ConfigError) fail(error.message);
  throw error;
});
console.log(
  basename(path) === "layeryard.config.example.json"
    ? `There is no layeryard.config.json yet, so this is the example fleet from ${path}`
    : `Using ${path}`,
);

const fleet = new Fleet(config.printers);
const app = await buildApp({ fleet, webRoot });
await app.listen({ host: HOST, port: PORT }).catch((error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") fail(`Port ${PORT} is in use. Is LayerYard already running?`);
  throw error;
});
console.log(`LayerYard is running at http://${HOST}:${PORT}`);
if (!existsSync(webRoot)) console.log("The web app is not built yet. Run npm run build, then start the server again.");

const stopping = new AbortController();
const running = fleet.run(stopping.signal);

for (const name of ["SIGINT", "SIGTERM"] as const) {
  // Only once, so a second signal ends the process even if something is stuck.
  process.once(name, async () => {
    console.log("Stopping");
    stopping.abort();
    await Promise.all([running, app.close()]);
    console.log("Stopped");
  });
}
