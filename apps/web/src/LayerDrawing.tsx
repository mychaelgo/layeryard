import { useId } from "react";
import { edgeOf, grooveOf } from "./color.ts";
import { type Course, type Picture, type Stack, describePicture, segmentsOf, stackOf } from "./layers.ts";

/** The job as a side view of layers on the plate. `size` sets how many layers are drawn, and CSS may scale it. */
export function LayerDrawing({ picture, size }: { picture: Picture; size: number }) {
  const label = describePicture(picture);
  const stack = stackOf(picture.kind === "stack" ? picture.progress : { done: 0, layers: null }, size);
  return (
    <svg className="layers" viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={label}>
      {picture.kind === "stack" && <Part picture={picture} stack={stack} size={size} />}
      <Plate stack={stack} known={picture.kind !== "unknown"} />
    </svg>
  );
}

function Plate({ stack: { sheet, bed }, known }: { stack: Stack; known: boolean }) {
  if (!known) {
    const y = sheet.y + sheet.height / 2;
    return <path className="layers-unknown" d={`M0 ${y}H${sheet.width}`} strokeWidth={sheet.height} />;
  }
  return (
    <>
      <rect {...sheet} fill="var(--graphite)" />
      <rect {...bed} fill="var(--dust)" />
    </>
  );
}

function Part({ picture, stack, size }: { picture: Extract<Picture, { kind: "stack" }>; stack: Stack; size: number }) {
  const clip = useId();
  const { laid, envelope, tip } = stack;
  const { state } = picture;
  const hollow = state === "last-known";
  const colors = picture.colors.length > 0 ? picture.colors : [null];
  const paint = colors.map((color) =>
    hollow || color === null
      ? { fill: hollow ? "var(--panel)" : "var(--dust)", groove: hollow ? "var(--dust)" : "var(--panel)", edge: "var(--dust)" }
      : { fill: color, groove: grooveOf(color), edge: edgeOf(color) },
  );
  const first = paint[0];
  const last = paint.at(-1);
  const top = laid.at(-1);

  return (
    <>
      {state !== "done" && (
        <path
          className="layers-to-come"
          d={`M${envelope.x + 0.5} ${envelope.y + envelope.height}V${envelope.y + 0.5}h${envelope.width - 1}V${envelope.y + envelope.height}`}
          strokeDasharray={size < 56 ? "1 2" : "2 3"}
        />
      )}
      <clipPath id={clip}>
        {laid.map((course) => (
          <rect key={course.y} className="layers-course" {...box(course)} rx={course.height / 2} />
        ))}
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        {laid.map((course, index) => (
          <g key={course.y}>
            {segmentsOf(index, paint, envelope, course.height).map((segment) => (
              <g key={segment.x}>
                <rect x={segment.x} y={course.y} width={segment.width} height={course.height} fill={segment.paint.fill} />
                <rect
                  x={segment.x}
                  y={course.y + course.height - 1}
                  width={segment.width}
                  height={1}
                  fill={segment.paint.groove}
                />
                {index >= laid.length - 2 && (
                  <rect x={segment.x} y={course.y} width={segment.width} height={1} fill={segment.paint.edge} />
                )}
              </g>
            ))}
            <rect x={course.x} y={course.y} width={1} height={course.height} fill={first?.edge} />
            <rect
              className="layers-course"
              {...box({ ...course, x: course.x + course.width - 1, width: 1 })}
              fill={last?.edge}
            />
          </g>
        ))}
      </g>
      {tip && (state === "printing" || state === "parked") && (
        <Nozzle
          stack={stack}
          at={state === "printing" ? tip : { x: size - stack.nozzle.width / 2, y: envelope.y }}
          halo={size < 88 ? 1 : 2}
        />
      )}
      {state === "stopped" && (
        <rect
          x={stack.bed.x}
          y={(top?.y ?? stack.sheet.y) - (size < 56 ? 2 : 3)}
          width={stack.bed.width}
          height={size < 56 ? 2 : 3}
          fill="var(--stop)"
        />
      )}
    </>
  );
}

/** Set as CSS so a growing layer can ease to its new length. */
function box({ x, y, width, height }: Course) {
  return { style: { x: `${x}px`, width: `${width}px` }, y, height };
}

/** A heater block, a shoulder and a cone, drawn with the tip at the origin. */
function Nozzle({ stack, at, halo }: { stack: Stack; at: { x: number; y: number }; halo: number }) {
  const { width, height } = stack.nozzle;
  const half = width / 2;
  const neck = half * 0.62;
  const tip = Math.max(1, width / 10);
  return (
    <path
      className="layers-nozzle"
      style={{ transform: `translate(${at.x}px, ${at.y}px)` }}
      strokeWidth={halo}
      d={[
        `M${-half} ${-height}H${half}V${-height * 0.5}H${neck}V${-height * 0.36}`,
        `L${tip} 0H${-tip}L${-neck} ${-height * 0.36}V${-height * 0.5}H${-half}Z`,
      ].join("")}
    />
  );
}
