import type { Point2d } from '../geometry/types';
import { roundPolylineCorners } from '../geometry/polyline';
import { hashString, seededRandom, type Roughness } from '../nodes/sketchGeometry';
import type { ProjectedConnector } from './types';

// A connector drawn by hand: one continuous line that drifts a little off the true path and back, with both ends
// left exactly where they are so the arrowheads stay on their nodes. One line (not the shapes' two passes) because
// the draw-on and pulse animations run along a single path. Every renderer calls this with the same path and seed,
// so the canvas, the SVG and the video agree.

/** Distance between the points the line is steered off its path at. */
const DRIFT_SPACING = 34;
/** Distance between the points that are drawn. */
const SAMPLE_SPACING = 8;
/** Pixels of drift per roughness step. */
const DRIFT_PER_STEP = 1;
/** A path this short has no room to wobble. */
const MIN_LENGTH = 12;

export function roughConnectorPath(path: readonly Point2d[], roughness: Roughness, seed: number): Point2d[] {
  if (roughness === 0 || path.length < 2) return [...path];
  const lengths = path.slice(1).map((to, index) => Math.hypot(to.x - path[index]!.x, to.y - path[index]!.y));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total < MIN_LENGTH) return [...path];
  const random = seededRandom(seed);
  const amplitude = Math.min(roughness * DRIFT_PER_STEP, total / 20);
  // Offsets the line is steered through, from nothing at the start to nothing at the end.
  const knots = Math.max(2, Math.round(total / DRIFT_SPACING));
  const offsets = Array.from({ length: knots + 1 }, (_, index) => (index === 0 || index === knots ? 0 : (random() * 2 - 1) * amplitude));
  const offsetAt = (distance: number) => {
    const position = Math.min(knots, Math.max(0, (distance / total) * knots));
    const index = Math.min(knots - 1, Math.floor(position));
    const t = position - index;
    const eased = t * t * (3 - 2 * t);
    return offsets[index]! * (1 - eased) + offsets[index + 1]! * eased;
  };
  const out: Point2d[] = [path[0]!];
  let travelled = 0;
  lengths.forEach((length, edge) => {
    const from = path[edge]!;
    const to = path[edge + 1]!;
    if (length === 0) return;
    const normal = { x: -(to.y - from.y) / length, y: (to.x - from.x) / length };
    const pieces = Math.max(1, Math.round(length / SAMPLE_SPACING));
    for (let piece = 1; piece <= pieces; piece += 1) {
      const t = piece / pieces;
      const offset = piece === pieces && edge === lengths.length - 1 ? 0 : offsetAt(travelled + length * t);
      out.push({ x: from.x + (to.x - from.x) * t + normal.x * offset, y: from.y + (to.y - from.y) * t + normal.y * offset });
    }
    travelled += length;
  });
  return out;
}

/** The line a connector follows, true: a bezier on its own samples, anything else with its corners rounded as the canvas rounds them. */
export function cleanConnectorPath(connector: Pick<ProjectedConnector, 'commands' | 'samples' | 'presentation'>): readonly Point2d[] {
  return connector.commands.some((command) => command.kind === 'cubic')
    ? connector.samples
    : roundPolylineCorners(connector.samples, connector.presentation.cornerRadius);
}

/** The line a connector is drawn along: its clean path, drifted by hand when roughness is set. Arrowheads and labels stay on the clean one. */
export function drawnConnectorPath(connector: Pick<ProjectedConnector, 'id' | 'commands' | 'samples' | 'presentation'>): readonly Point2d[] {
  return roughConnectorPath(cleanConnectorPath(connector), connector.presentation.roughness, hashString(connector.id));
}
