import type { Printer } from "@layeryard/core";
import { Bay } from "./Bay.tsx";
import type { Link } from "./link.ts";
import { inOrderOfNeed } from "./order.ts";
import { summarise } from "./summary.ts";
import { ago } from "./time.ts";

export function FleetScreen({ link, now }: { link: Link; now: number }) {
  return (
    <div className="screen">
      <header>
        <p className="product">LayerYard</p>
        <Headline link={link} now={now} />
      </header>
      <main>{(link.kind === "live" || link.kind === "lost") && <Fleet printers={link.printers} now={now} />}</main>
    </div>
  );
}

function Headline({ link, now }: { link: Link; now: number }) {
  switch (link.kind) {
    case "connecting":
      return <h1>Connecting to the server.</h1>;
    case "unreachable":
      return link.why === "unreadable" ? (
        <>
          <h1>This page cannot read what the server sends.</h1>
          <p>The server may have been updated. Reload the page.</p>
        </>
      ) : (
        <>
          <h1>The server is not answering.</h1>
          <p>Check that LayerYard is running on its computer. This page keeps trying.</p>
        </>
      );
    case "live":
      return <h1 aria-live="polite">{summarise(link.printers, now)}</h1>;
    case "lost":
      return (
        <>
          <div className="lost" role="status">
            <p className="label label-stop">Not connected</p>
            <p>
              {link.why === "unreadable"
                ? "The server sent something this page cannot read. Reload the page."
                : "The server stopped answering. This page keeps trying."}{" "}
              Everything below was true {ago(link.since, now)}.
            </p>
          </div>
          <h1>{summarise(link.printers, now)}</h1>
        </>
      );
  }
}

function Fleet({ printers, now }: { printers: Printer[]; now: number }) {
  if (printers.length === 0) {
    return (
      <div className="empty">
        <p>
          Add each printer to <strong>layeryard.config.json</strong> on the computer that runs LayerYard, then restart
          the server. The file <strong>layeryard.config.example.json</strong> shows what to write.
        </p>
      </div>
    );
  }
  return (
    <ul className="bays">
      {inOrderOfNeed(printers).map((printer) => (
        <Bay key={printer.id} printer={printer} now={now} />
      ))}
    </ul>
  );
}
