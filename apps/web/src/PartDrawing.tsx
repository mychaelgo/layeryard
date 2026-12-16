import { memo, useState } from "react";
import { paintFor } from "./color.ts";
import { type Picture, colorIndexAt, describePicture } from "./layers.ts";

const CENTRE = 120;
const PLATE = 150;
const BASE = 196;
const PITCH = 5;
/** Where a layer's lit face sits above its side. The gap left under it reads as the line between layers. */
const FACE = 3.4;
const UNKNOWN_FILAMENT = "#8d969f";

/** Stacked square slabs seen from a corner: printed layers solid, the rest as dashed outlines. */
export function PartDrawing({ picture }: { picture: Picture }) {
  const old = picture.kind === "part" && picture.state === "last-known";
  return (
    <svg className={old ? "part last-known" : "part"} viewBox="0 18 240 250" role="img" aria-label={describePicture(picture)}>
      {picture.kind === "unknown" ? (
        <Slab y={BASE + 6} size={PLATE} className="ghost" />
      ) : (
        <>
          <Slab y={BASE + 12} size={PLATE} className="plate-side" />
          <Slab y={BASE + 6} size={PLATE} className="plate" />
        </>
      )}
      {picture.kind === "part" && (
        <Part colors={picture.colors.join(" ")} laid={picture.laid} total={picture.total} state={picture.state} />
      )}
    </svg>
  );
}

type PartProps = { colors: string; laid: number; total: number; state: Extract<Picture, { kind: "part" }>["state"] };

/** Takes plain values, so a message that changes nothing here draws nothing again. */
const Part = memo(function Part({ colors, laid, total, state }: PartProps) {
  // Layers that were there when the panel appeared hold still. Only later ones drop in.
  const [there] = useState(laid);
  const paints = (colors || UNKNOWN_FILAMENT).split(" ").map(paintFor);
  return (
    <>
      {Array.from({ length: laid }, (_, layer) => {
          const paint = paints[colorIndexAt(layer, total, paints.length)];
          const y = BASE + 3 - layer * PITCH;
          const top = layer === laid - 1;
          return (
            <g key={layer} className={layer >= there ? "new-layer" : undefined}>
              <Slab y={y} size={sizeAt(layer, total)} fill={paint?.side} />
              <Slab
                y={y - FACE}
                size={sizeAt(layer, total)}
                fill={top ? paint?.top : paint?.face}
                stroke={top ? paint?.edge : undefined}
              />
            </g>
          );
        })}
      {(state === "growing" || state === "last-known") &&
        outlinesOf(laid, total).map((layer) => (
          <Slab key={layer} y={BASE - layer * PITCH} size={sizeAt(layer, total)} className="ghost" />
        ))}
    </>
  );
});

/** Halfway through what is left, and the finished top. An unstarted job also shows where it will stand. */
function outlinesOf(laid: number, total: number): number[] {
  if (laid === total) return [];
  return [...new Set([...(laid === 0 ? [0] : []), laid + Math.round((total - laid) / 2), total])];
}

/** A gentle belly, so the stack reads as an object and not as a bar chart. */
function sizeAt(layer: number, total: number): number {
  return 78 + 20 * Math.sin((layer / Math.max(total, 12)) * Math.PI * 1.15 + 0.5);
}

type SlabProps = { y: number; size: number; className?: string; fill?: string | undefined; stroke?: string | undefined };

function Slab({ y, size, ...look }: SlabProps) {
  return (
    <rect
      x={-size / 2}
      y={-size / 2}
      width={size}
      height={size}
      rx={size * 0.2}
      transform={`translate(${CENTRE} ${y}) scale(1 .56) rotate(45)`}
      {...look}
    />
  );
}
