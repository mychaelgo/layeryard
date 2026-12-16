function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast between two `#rrggbb` colours. */
export function contrast(a: string, b: string): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** The line between two layers of one filament. Very dark filament needs a lighter line to show any. */
export function grooveOf(filament: string): string {
  return luminance(filament) < 0.05
    ? `color-mix(in oklab, ${filament} 62%, white)`
    : `color-mix(in oklab, ${filament} 68%, black)`;
}

/** An outline that shows on either theme, because it leans towards the text colour. */
export function edgeOf(filament: string): string {
  return `color-mix(in oklab, ${filament} 32%, var(--graphite))`;
}
