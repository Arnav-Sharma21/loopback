// Single source of truth for loopback's 8x8 pixel emblem and its SVG/favicon exports.

// Two opposing cycle arrows on an 8x8 pixel grid.
export const LOOP_ORBIT: readonly (readonly [number, number])[] = [
  [1, 2], [1, 1], [2, 0], [3, 0], [4, 0], [5, 0], [6, 1], [6, 2], [7, 2], [6, 3], [5, 2],
  [6, 5], [6, 6], [5, 7], [4, 7], [3, 7], [2, 7], [1, 6], [1, 5], [0, 5], [1, 4], [2, 5],
]

// Matches --ink (#09090a) and the top-to-bottom --paper -> --muted shading from src/style.css (dark theme).
export const LOGO_INK = '#09090a'
export const LOGO_TILE_BORDER = '#29292a'
export const PIXEL_ROW_COLORS = ['#f4f3ef', '#e5e4e0', '#d3d2cd', '#989690'] as const

export function pixelRowFill(y: number): string {
  if (y <= 1) return PIXEL_ROW_COLORS[0]
  if (y <= 3) return PIXEL_ROW_COLORS[1]
  if (y <= 5) return PIXEL_ROW_COLORS[2]
  return PIXEL_ROW_COLORS[3]
}

// Builds the 10x10 SVG favicon directly from LOOP_ORBIT using pure <rect> shapes (no scripts or external refs).
export function renderFaviconSvg(opts: { square?: boolean } = {}): string {
  const pad = 1
  const tile = opts.square
    ? `  <rect width="10" height="10" fill="${LOGO_INK}"/>`
    : `  <rect x="0.12" y="0.12" width="9.76" height="9.76" rx="2.2" fill="${LOGO_INK}" stroke="${LOGO_TILE_BORDER}" stroke-width="0.25"/>`
  const pixels = LOOP_ORBIT.map(([x, y]) =>
    `  <rect x="${(pad + x + 0.07).toFixed(2)}" y="${(pad + y + 0.07).toFixed(2)}" width="0.86" height="0.86" rx="0.1" fill="${pixelRowFill(y)}"/>`,
  ).join('\n')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">\n${tile}\n${pixels}\n</svg>\n`
}
