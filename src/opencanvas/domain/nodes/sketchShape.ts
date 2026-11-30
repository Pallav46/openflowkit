import type { Point2d } from '../geometry/types';
import { mixHex, normalizeHex } from '../../../lib/colorUtils';
import type { NodeStyle } from './nodeStyle';
import { hashString, hatchSegments, roughStrokes, type FillPattern, type Segment, type Stroke } from './sketchGeometry';

/** Pixels between two hatch lines. */
export const HATCH_GAP = 9;
export const HATCH_WIDTH = 1.25;
/** Under this a hatch line has no room to read as a pattern. */
const MIN_HATCH_SIDE = 12;

export interface SketchShape {
  /** The true outline: what the flat fill covers and the hatch is clipped to. */
  readonly outline: readonly Point2d[];
  /** The pen strokes that draw the edge: the outline itself when crisp, two hand-drawn passes per edge when rough. */
  readonly strokes: readonly Stroke[];
  /** Fill-hatch lines, empty for a flat fill. */
  readonly hatch: readonly Segment[];
  /** Colour of the hatch lines. */
  readonly ink: string;
  /** True when the fill is flooded flat under the outline; false when the hatch stands in for it. */
  readonly flood: boolean;
}

function hex(color: string): string | null {
  const normal = normalizeHex(color);
  return normal ? normal.slice(0, 7) : null;
}

/** A hatch reads best in the fill's colour pulled toward the outline's, so a pale fill still shows. */
function hatchInk(style: NodeStyle): string {
  const fill = hex(style.fill);
  const stroke = hex(style.stroke);
  if (fill && stroke) return mixHex(fill, stroke, 0.5);
  return fill ?? stroke ?? '#555952';
}

/** The hatch that replaces a flat fill, if the outline has room for the pattern. */
export function sketchFillHatch(outline: readonly Point2d[], fillStyle: FillPattern): Segment[] {
  if (fillStyle === 'solid') return [];
  const xs = outline.map((point) => point.x);
  const ys = outline.map((point) => point.y);
  const roomy = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) >= MIN_HATCH_SIDE;
  return roomy ? hatchSegments(outline, fillStyle, HATCH_GAP) : [];
}

/**
 * The hand-drawn look of one shape: its hand-drawn edge strokes and hatched fill, or null when it is crisp and
 * flat (every renderer then keeps its plain path, so nothing existing changes). Seeded by the node id.
 */
export function sketchShape(outline: readonly Point2d[], style: NodeStyle, nodeId: string): SketchShape | null {
  if (style.roughness === 0 && style.fillStyle === 'solid') return null;
  const hatch = sketchFillHatch(outline, style.fillStyle);
  // A shape too small to hatch keeps its flat fill rather than going empty.
  return { outline, strokes: roughStrokes(outline, style.roughness, hashString(nodeId)), hatch, ink: hatchInk(style), flood: hatch.length === 0 };
}
