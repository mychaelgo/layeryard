import type { Printer } from "@layeryard/core";
import { LayerDrawing } from "./LayerDrawing.tsx";
import { pictureOf } from "./layers.ts";
import { Spools } from "./Spools.tsx";
import { wordsFor } from "./words.ts";

export function Bay({ printer, now }: { printer: Printer; now: number }) {
  const { need, job, detail, time } = wordsFor(printer, now);
  const size = need ? 144 : 96;
  return (
    <li className={need ? "bay bay-needs-you" : "bay"}>
      <div className="bay-drawing">
        {/* The key starts a new drawing at a new size. Otherwise its layers would slide to their new places. */}
        <LayerDrawing key={size} picture={pictureOf(printer)} size={size} />
      </div>
      <div className="bay-name">
        <h2>{printer.name}</h2>
        {printer.model !== printer.name && <p>{printer.model}</p>}
      </div>
      <div className="bay-job">
        {job && <p className="job-name">{job}</p>}
        <p className="job-detail">{detail}</p>
      </div>
      {need && (
        <div className="bay-need">
          <p className={`label label-${need.tone}`}>{need.label}</p>
          <p className="need-what">{need.what}</p>
          <p>{need.action}</p>
        </div>
      )}
      {time && (
        <div className="bay-time">
          <p className="time-main">{time.main}</p>
          {time.sub && <p className="time-sub">{time.sub}</p>}
        </div>
      )}
      {printer.report && printer.report.feeders.length > 0 && <Spools report={printer.report} />}
    </li>
  );
}
