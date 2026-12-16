import type { Filament, PrinterReport } from "@layeryard/core";
import { edgeOf, grooveOf } from "./color.ts";
import { type SpoolGroup, slotSentence, slotText, spoolBlocks } from "./spools.ts";

export function Spools({ report }: { report: PrinterReport }) {
  return (
    <div className="spools">
      {spoolBlocks(report).map((block) => (
        <div className="spool-block" key={block.id}>
          <div className="spool-groups">
            {block.groups.map((group) => (
              <Group key={group.id} group={group} />
            ))}
          </div>
          {block.caption && <p className="spool-caption">{block.caption}</p>}
        </div>
      ))}
    </div>
  );
}

function Group({ group: { feeds, slots } }: { group: SpoolGroup }) {
  return (
    <div className="spool-group" style={{ "--slots": slots.length }}>
      <ul>
        {slots.map(({ slot, label }) => (
          <li key={slot.id}>
            <Spool filament={slot.filament} />
            <span className="spool-label">{label}</span>
            <span className="spool-text" aria-hidden="true">
              <SlotText {...slotText(slot)} />
            </span>
            <span className="unseen">{slotSentence(slot)}</span>
          </li>
        ))}
      </ul>
      {feeds && (
        <>
          <div className="spool-bracket" aria-hidden="true" />
          <p className="spool-caption">{feeds}</p>
        </>
      )}
    </div>
  );
}

function SlotText({ material, amount }: ReturnType<typeof slotText>) {
  return (
    <>
      <span>{material}</span> {amount && <span>{amount}</span>}
    </>
  );
}

const SIZE = 36;
const FLANGE = 17.5;
const HUB = 5;
const FULL = FLANGE - 2 - HUB;
const WINDING = 3;

/** A spool from the side. The band of filament is as thick as what remains, out from the hub. */
function Spool({ filament }: { filament: Filament | null }) {
  const thickness = filament ? Math.max(1, (FULL * (filament.remainingPct ?? 100)) / 100) : 0;
  const middle = HUB + thickness / 2;
  const solid = filament?.colors[0] ?? "#808080";
  const windings = Array.from({ length: Math.ceil(thickness / WINDING) - 1 }, (_, nth) => HUB + (nth + 1) * WINDING);
  const centre = { cx: SIZE / 2, cy: SIZE / 2 };
  return (
    <svg className="spool" viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} aria-hidden="true">
      <circle {...centre} r={FLANGE} className="spool-flange" />
      {filament && (
        <>
          {filament.colors.map((color, index) => (
            <circle
              // Colours can repeat within one filament.
              key={`${index}${color}`}
              {...centre}
              r={middle}
              fill="none"
              stroke={color}
              strokeWidth={thickness}
              pathLength={filament.colors.length}
              strokeDasharray={filament.colors.length > 1 ? `1 ${filament.colors.length - 1}` : undefined}
              strokeDashoffset={-index}
            />
          ))}
          {filament.colors.length === 1 && windings.map((r) => (
            <circle key={r} {...centre} r={r} fill="none" stroke={grooveOf(solid)} strokeWidth={0.75} />
          ))}
          <circle {...centre} r={HUB + thickness} fill="none" stroke={edgeOf(solid)} strokeWidth={1.25} />
          <circle {...centre} r={HUB} fill="none" stroke={edgeOf(solid)} strokeWidth={1.25} />
        </>
      )}
    </svg>
  );
}
