import "./fixtures.css";
import { useEffect, useState, useSyncExternalStore } from "react";
import { App } from "../App.tsx";
import { Panel } from "../Panel.tsx";
import { PartDrawing } from "../PartDrawing.tsx";
import { tintFor } from "../color.ts";
import { jobColors, pictureOf } from "../layers.ts";
import { NOW, type Scene, drawings, everyState, scenes } from "./fleet.ts";
import { ADDRESSES, pretendServer } from "./server.ts";

/**
 * `?fixtures=1` shows every panel and links to every screen. `&scene=workshop` shows one screen as it would really
 * look, with a pretend server behind the dialogs. Adding `&run=1` moves the running jobs on.
 */
export function FixturesPage() {
  const query = new URLSearchParams(location.search);
  const name = query.get("scene");
  if (name === "drawings") return <Drawings />;
  const scene = name ? scenes[name] : undefined;
  if (scene) return <SceneScreen scene={scene} run={query.has("run")} />;

  return (
    <div className="fixtures">
      <h1>Fixtures</h1>
      <ul className="fixture-links">
        {Object.entries(scenes).map(([id, { title }]) => (
          <li key={id}>
            <a href={`?fixtures=1&scene=${id}`}>{title}</a>
          </li>
        ))}
        <li>
          <a href="?fixtures=1&scene=drawings">The drawing, in every filament and amount</a>
        </li>
      </ul>
      <p>In a screen, the address you type into the dialog decides the answer.</p>
      <ul className="fixture-addresses">
        {Object.entries(ADDRESSES).map(([address, answer]) => (
          <li key={address}>
            <strong>{address}</strong> {answer}
          </li>
        ))}
      </ul>
      {everyState.map(({ title, printers }) => (
        <section key={title}>
          <h3>{title}</h3>
          <ul className="panels">
            {printers.map((printer) => (
              <Panel key={printer.id} printer={printer} now={NOW} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function SceneScreen({ scene, run }: { scene: Scene; run: boolean }) {
  const [server] = useState(() => pretendServer(scene));
  const printers = useSyncExternalStore(server.subscribe, server.printers);
  useEffect(() => {
    if (!run) return;
    const timer = setInterval(() => server.advance(2), 500);
    return () => clearInterval(timer);
  }, [server, run]);
  return <App link={"printers" in scene.link ? { ...scene.link, printers } : scene.link} now={NOW} api={server.api} />;
}

function Drawings() {
  return (
    <div className="fixture-drawings">
      {drawings.map(({ name, printers }) => (
        <div key={name}>
          {printers.map((printer) => {
            const activity = printer.report?.activity;
            const colors = printer.report && activity && "job" in activity && activity.job ? jobColors(printer.report, activity.job) : [];
            const tint = tintFor(colors);
            return (
              <div key={printer.id} className="stage" style={{ "--stage-light": tint.light, "--stage-dark": tint.dark }}>
                <PartDrawing picture={pictureOf(printer)} />
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
