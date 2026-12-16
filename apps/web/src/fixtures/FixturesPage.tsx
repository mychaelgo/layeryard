import "./fixtures.css";
import { Bay } from "../Bay.tsx";
import { FleetScreen } from "../FleetScreen.tsx";
import { LayerDrawing } from "../LayerDrawing.tsx";
import { pictureOf } from "../layers.ts";
import { NOW, everyState, scenes } from "./fleet.ts";

/** `?fixtures=1` shows everything. Adding `&scene=workshop` shows one screen as it would really look. */
export function FixturesPage() {
  const name = new URLSearchParams(location.search).get("scene");
  if (name === "drawing") return <Drawings />;
  const scene = name ? scenes[name] : undefined;
  if (scene) return <FleetScreen link={scene.link} now={NOW} />;

  return (
    <div className="fixtures">
      <nav>
        {[...Object.entries(scenes).map(([key, { title }]) => [key, title] as const), ["drawing", "The layer drawing"] as const].map(
          ([key, title]) => (
            <a key={key} href={`?fixtures=1&scene=${key}`}>
              {title}
            </a>
          ),
        )}
      </nav>
      <div className="screen">
        {everyState.map(({ title, printers }) => (
          <section key={title}>
            <h3>{title}</h3>
            <ul className="bays">
              {printers.map((printer) => (
                <Bay key={printer.id} printer={printer} now={NOW} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {Object.entries(scenes)
        .filter(([key]) => key !== "many")
        .map(([key, { title, link }]) => (
          <section key={key}>
            <h3>{title}</h3>
            <FleetScreen link={link} now={NOW} />
          </section>
        ))}
      <Drawings />
    </div>
  );
}

function Drawings() {
  return (
    <div className="fixture-drawings">
      {[40, 64, 128, 200].map((size) => (
        <div key={size}>
          {everyState.map(({ title, printers }) =>
            printers.map((printer) => (
              <div key={printer.id} title={title} style={{ width: size }}>
                <LayerDrawing picture={pictureOf(printer)} size={size} />
              </div>
            )),
          )}
        </div>
      ))}
    </div>
  );
}
