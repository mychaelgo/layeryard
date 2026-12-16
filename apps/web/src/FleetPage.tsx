import type { Printer } from "@layeryard/core";
import { Panel } from "./Panel.tsx";
import { PartDrawing } from "./PartDrawing.tsx";
import { type Frame, PageTop } from "./PageTop.tsx";
import { tintFor } from "./color.ts";
import { inOrderOfNeed } from "./order.ts";
import { summarise } from "./summary.ts";

export function FleetPage({ printers, ...frame }: Frame & { printers: Printer[] }) {
  const { now } = frame;
  return (
    <>
      <PageTop {...frame} {...summarise(printers, now)} />
      {printers.length > 0 ? (
        <ul className="panels">
          {inOrderOfNeed(printers).map((printer) => (
            <Panel key={printer.id} printer={printer} now={now} />
          ))}
        </ul>
      ) : (
        <EmptyStage />
      )}
    </>
  );
}

function EmptyStage() {
  const tint = tintFor([]);
  return (
    <div className="stage stage-alone" style={{ "--stage-light": tint.light, "--stage-dark": tint.dark }}>
      <PartDrawing picture={{ kind: "empty-plate" }} />
    </div>
  );
}
