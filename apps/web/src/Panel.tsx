import type { Printer } from "@layeryard/core";
import { PartDrawing } from "./PartDrawing.tsx";
import { Spools } from "./Spools.tsx";
import { tintFor } from "./color.ts";
import { pictureOf } from "./layers.ts";
import { wordsFor } from "./words.ts";

export function Panel({ printer, now }: { printer: Printer; now: number }) {
  const { status, time, job, detail, left, need } = wordsFor(printer, now);
  const picture = pictureOf(printer);
  const part = picture.kind === "part" ? picture : null;
  const tint = tintFor(part && part.state !== "last-known" ? part.colors : []);
  return (
    <li className={need ? "panel panel-needs-you" : "panel"}>
      <div className="stage" style={{ "--stage-light": tint.light, "--stage-dark": tint.dark }}>
        <p className="status">{status}</p>
        {/* A new job is a new part, so its layers do not count as growth of the last one. */}
        <PartDrawing key={job} picture={picture} />
      </div>
      <div className="panel-body">
        <div className="panel-head">
          <h2>{printer.name}</h2>
          {time && <p className="panel-time">{time}</p>}
        </div>
        <div>
          {job && (
            <p className="panel-job" title={job}>
              {job}
            </p>
          )}
          <div className="panel-detail">
            <p>{detail}</p>
            {left && <p>{left}</p>}
          </div>
        </div>
        {part && (
          <div className="bar">
            <div style={{ width: `${part.progress * 100}%` }} />
          </div>
        )}
        {printer.report && <Spools report={printer.report} />}
        {need && (
          <p className="panel-need">
            <strong>{need.what}</strong> {need.action}
          </p>
        )}
      </div>
    </li>
  );
}
