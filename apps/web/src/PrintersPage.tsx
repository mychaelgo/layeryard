import { type Connection, type Printer, type PrinterId, type PrinterSetup, catalog } from "@layeryard/core";
import { type Frame, PageTop } from "./PageTop.tsx";
import { inWords } from "./summary.ts";
import { duration } from "./time.ts";
import type { Setup } from "./useSetup.ts";
import { asSentence } from "./words.ts";

type Props = Frame & { printers: Printer[]; setup: Setup; onEdit: (printer: PrinterSetup) => void; onRemove: (printer: PrinterSetup) => void };

export function PrintersPage({ printers, setup, onEdit, onRemove, ...frame }: Props) {
  const { link, now } = frame;
  const { known, problem } = setup;
  const live = new Map(printers.map((printer) => [printer.id, printer]));
  return (
    <>
      <PageTop {...frame} heading="Printers" sentence={sentenceFor(known?.printers ?? null, live, link.kind === "live")} />
      {problem && (
        <div className="notice notice-lost" role="status">
          <p>
            <strong>The list of printers did not load.</strong> {asSentence(problem)}
          </p>
          <button type="button" className="button" onClick={setup.reload}>
            Load again
          </button>
        </div>
      )}
      {known && known.printers.length > 0 && (
        <ul className="rows">
          {known.printers.map((printer) => (
            <Row
              key={printer.id}
              printer={printer}
              connection={link.kind === "live" ? (live.get(printer.id)?.connection ?? { kind: "connecting" }) : null}
              now={now}
              onEdit={known.example ? null : () => onEdit(printer)}
              onRemove={known.example ? null : () => onRemove(printer)}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function sentenceFor(printers: PrinterSetup[] | null, live: Map<PrinterId, Printer>, heard: boolean): string {
  if (printers === null) return "";
  const count = printers.length;
  if (count === 0) return "Add the first one to see what it is doing.";
  if (!heard) return "";
  const online = printers.filter(({ id }) => live.get(id)?.connection.kind === "online").length;
  if (online === count) return count === 1 ? "It is connected." : count === 2 ? "Both are connected." : `All ${inWords(count)} are connected.`;
  if (online === 0) return count === 1 ? "It is not connected." : "None are connected.";
  return `${online} of ${count} ${online === 1 ? "is" : "are"} connected.`;
}

type RowProps = {
  printer: PrinterSetup;
  /** Null while this page does not hear from the server. */
  connection: Connection | null;
  now: number;
  onEdit: (() => void) | null;
  onRemove: (() => void) | null;
};

function Row({ printer, connection, now, onEdit, onRemove }: RowProps) {
  const entry = printer.catalogId && catalog[printer.catalogId];
  return (
    <li className="row">
      <div className="row-name">
        <h2>{printer.name}</h2>
        <p className="quiet">{entry ? `${entry.brand} ${entry.model}` : printer.model}</p>
      </div>
      <dl>
        <div>
          <dt>Address</dt>
          <dd>{printer.host ?? "None, it is simulated"}</dd>
        </div>
        <div>
          <dt>Connection</dt>
          <dd>
            <ConnectionText connection={connection} now={now} />
          </dd>
        </div>
      </dl>
      {onEdit && onRemove && (
        <div className="row-actions">
          <button type="button" className="button" aria-label={`Edit ${printer.name}`} onClick={onEdit}>
            Edit
          </button>
          <button type="button" className="button" aria-label={`Remove ${printer.name}`} onClick={onRemove}>
            Remove
          </button>
        </div>
      )}
    </li>
  );
}

function ConnectionText({ connection, now }: Pick<RowProps, "connection" | "now">) {
  switch (connection?.kind) {
    case undefined:
      return "Not known";
    case "online":
      return "Connected";
    case "connecting":
      return "Connecting";
    case "offline":
      return (
        <>
          <strong className="offline">Offline for {duration(now - Date.parse(connection.since))}.</strong>{" "}
          {asSentence(connection.reason)}
        </>
      );
  }
}
