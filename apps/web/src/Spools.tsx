import type { Filament, PrinterReport } from "@layeryard/core";
import { amountText, spoolGroups } from "./spools.ts";

export function Spools({ report, materials = false }: { report: PrinterReport; materials?: boolean }) {
  const groups = spoolGroups(report);
  if (groups.length === 0) return null;
  return (
    <div className="spool-groups">
      {groups.map(({ id, label, loaded, spools }) => (
        <div key={id}>
          <div className="spool-unit">
            <p>{label}</p>
            {loaded && <p aria-hidden="true">{loaded}</p>}
          </div>
          <ul className="spools">
            {spools.map(({ id, label, filament, marked, sentence }) => (
              <li key={id}>
                <Ring filament={filament} />
                <div className="spool-text" aria-hidden="true">
                  <p className={marked ? "spool-slot spool-marked" : "spool-slot"}>{label}</p>
                  {(filament || !materials) && <p>{amountText(filament)}</p>}
                </div>
                {materials && (
                  <p className="spool-material" aria-hidden="true">
                    {filament?.material ?? amountText(filament)}
                  </p>
                )}
                <span className="unseen">{sentence}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** How far the darker or lighter outline shows past each end, in percent of the way round. */
const EDGE = 1.6;
const BAND = { cx: 11, cy: 11, r: 7, pathLength: 100 };

/** Fills clockwise from the top with what remains. Several colours in one filament share the filled part. */
function Ring({ filament }: { filament: Filament | null }) {
  const left = filament ? (filament.remainingPct ?? 100) : 0;
  const colors = filament?.colors ?? [];
  const share = left / Math.max(1, colors.length);
  const edged = Math.min(100, left + 2 * EDGE);
  return (
    <svg className="ring" viewBox="0 0 22 22" width="20" height="20" aria-hidden="true">
      {filament ? (
        <circle {...BAND} className="ring-rest" strokeWidth="8" />
      ) : (
        <circle {...BAND} r={10} className="ring-empty" strokeDasharray="5 5" />
      )}
      {left > 0 && (
        <circle
          {...BAND}
          strokeWidth="8"
          stroke={`color-mix(in oklab, ${colors[0]} 58%, var(--ink))`}
          strokeDasharray={`${edged} ${100 - edged}`}
          strokeDashoffset={EDGE}
        />
      )}
      {left > 0 &&
        colors.map((color, index) => (
          <circle
            key={index}
            {...BAND}
            strokeWidth="6.4"
            stroke={color}
            strokeDasharray={`${share} 200`}
            strokeDashoffset={-share * index}
          />
        ))}
    </svg>
  );
}
