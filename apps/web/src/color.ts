type Triple = [number, number, number];

const channels = (hex: string): Triple => {
  const at = (start: number) => Number.parseInt(hex.slice(start, start + 2), 16) / 255;
  return [at(1), at(3), at(5)];
};

const toHex = (rgb: Triple): string =>
  `#${rgb.map((value) => Math.round(Math.min(1, Math.max(0, value)) * 255).toString(16).padStart(2, "0")).join("")}`;

const toLinear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(toLinear) as Triple;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast between two `#rrggbb` colours. */
export function contrast(a: string, b: string): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const mix = (hex: string, ground: string, share: number) => {
  const under = channels(ground);
  return toHex(channels(hex).map((value, index) => value * share + (under[index] ?? 0) * (1 - share)) as Triple);
};

/** Black, white and grey filament, including the slightly warm and cool ones. */
function isNeutral(hex: string): boolean {
  const rgb = channels(hex);
  return Math.max(...rgb) - Math.min(...rgb) < 0.1;
}

export type Tint = { light: string; dark: string };
const NEUTRAL: Tint = { light: "#e9ecef", dark: "#2a2f35" };

/** Dark colours give a muddy tint, so they are first scaled up to a medium one. */
function brighten(hex: string): string {
  return scale(hex, Math.max(1, 0.7 / Math.max(...channels(hex))));
}

/** The stage behind a job, from its first filament that has a colour. */
export function tintFor(filaments: readonly string[]): Tint {
  const coloured = filaments.find((hex) => !isNeutral(hex));
  const main = coloured && brighten(coloured);
  return main ? { light: mix(main, "#ffffff", 0.17), dark: mix(main, "#1b1e22", 0.2) } : NEUTRAL;
}

const scale = (hex: string, by: number) => toHex(channels(hex).map((value) => value * by) as Triple);
const lighten = (hex: string, by: number) => mix(hex, "#ffffff", 1 - by);

export type Paint = { side: string; face: string; top: string; edge: string };

/**
 * The shades of one printed layer. Dark filament gets a lighter edge to stand out on a dark stage,
 * and near black gets lighter faces too, or its layers would run together.
 */
export function paintFor(filament: string): Paint {
  const light = luminance(filament);
  if (light < 0.02) {
    return {
      side: lighten(filament, 0.06),
      face: lighten(filament, 0.2),
      top: lighten(filament, 0.17),
      edge: lighten(filament, 0.4),
    };
  }
  return {
    side: scale(filament, 0.72),
    face: filament,
    top: scale(filament, 1.08),
    edge: light < 0.05 ? lighten(filament, 0.3) : scale(filament, 0.86),
  };
}
