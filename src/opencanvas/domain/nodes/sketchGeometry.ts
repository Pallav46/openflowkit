import type { Point2d } from '../geometry/types';

// The two hand-drawn looks of a shape, as pure geometry: a wobbled outline and a hatched fill. Every
// renderer (canvas, SVG export) calls these, so a shape looks the same wherever it is drawn. Nothing
// here is random per render: the wobble is seeded from the node id, so a reload, an export and a test
// all see the same sketch.

export type FillPattern = 'solid' | 'hachure' | 'cross-hatch';
export type Roughness = 0 | 1 | 2;

/** A drawn line: the two ends, in the same space as the outline it came from. */
export type Segment = readonly [Point2d, Point2d];

/** Pixels of endpoint jitter per roughness step. */
const JITTER_PER_STEP = 1.1;
/** A turn sharper than this is a corner: a hand lifts and starts a new stroke there. */
const CORNER_TURN = Math.PI / 6;
/** Distance between the points a smooth stroke is steered through. */
const CURVE_SPACING = 22;

/** One pen stroke: a polyline, open (a hand-drawn edge) or closed (the crisp outline). */
export interface Stroke {
  readonly points: readonly Point2d[];
  readonly closed: boolean;
}

/** FNV-1a: a stable 32-bit seed from any text (a node id). */
export function hashString(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return hash >>> 0;
}

/** mulberry32: a small seeded generator, [0, 1). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

type Random = () => number;

const between = (random: Random, low: number, high: number) => low + random() * (high - low);

function lengthOf(points: readonly Point2d[], closed: boolean): number {
  let total = 0;
  const count = closed ? points.length : points.length - 1;
  for (let index = 0; index < count; index += 1) {
    const from = points[index]!;
    const to = points[(index + 1) % points.length]!;
    total += Math.hypot(to.x - from.x, to.y - from.y);
  }
  return total;
}

/** The points a smooth stroke is steered through: the outline sampled every `CURVE_SPACING`, from `phase` (a 0..1 share of the way round). */
function waypoints(points: readonly Point2d[], closed: boolean, phase: number): Point2d[] {
  const total = lengthOf(points, closed);
  const count = Math.max(closed ? 6 : 2, Math.round(total / CURVE_SPACING));
  const out: Point2d[] = [];
  const edges = closed ? points.length : points.length - 1;
  const edgeLengths = Array.from({ length: edges }, (_, index) => {
    const to = points[(index + 1) % points.length]!;
    return Math.hypot(to.x - points[index]!.x, to.y - points[index]!.y);
  });
  for (let step = 0; step < (closed ? count : count + 1); step += 1) {
    let distance = ((closed ? step / count + phase : step / count) % 1) * total;
    if (!closed && step === count) distance = total;
    let edge = 0;
    while (edge < edges - 1 && distance > edgeLengths[edge]!) {
      distance -= edgeLengths[edge]!;
      edge += 1;
    }
    const from = points[edge]!;
    const to = points[(edge + 1) % points.length]!;
    const t = edgeLengths[edge]! === 0 ? 0 : Math.min(1, distance / edgeLengths[edge]!);
    out.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
  }
  return out;
}

/** Catmull-Rom through the points, `steps` samples per span; a closed loop wraps and runs `extra` spans past its start. */
function throughPoints(points: readonly Point2d[], closed: boolean, steps: number, extra: number): Point2d[] {
  const at = (index: number) => points[closed ? ((index % points.length) + points.length) % points.length
    : Math.max(0, Math.min(points.length - 1, index))]!;
  const spans = closed ? points.length + extra : points.length - 1;
  const out: Point2d[] = [];
  for (let span = 0; span < spans; span += 1) {
    const [p0, p1, p2, p3] = [at(span - 1), at(span), at(span + 1), at(span + 2)];
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const blend = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: blend(p0.x, p1.x, p2.x, p3.x), y: blend(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  const last = at(spans);
  out.push({ x: last.x, y: last.y });
  return out;
}

/** One hand-drawn straight edge: its ends nudged and run a little past, bowed through the middle. */
function handLine(from: Point2d, to: Point2d, amplitude: number, bow: number, random: Random): Point2d[] {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const across = { x: -along.y, y: along.x };
  const nudge = () => ({ x: between(random, -amplitude, amplitude), y: between(random, -amplitude, amplitude) });
  const [startNudge, endNudge] = [nudge(), nudge()];
  const startRun = between(random, -0.3, 1.2) * amplitude;
  const endRun = between(random, -0.3, 1.2) * amplitude;
  const start = { x: from.x - along.x * startRun + startNudge.x, y: from.y - along.y * startRun + startNudge.y };
  const end = { x: to.x + along.x * endRun + endNudge.x, y: to.y + along.y * endRun + endNudge.y };
  const swell = between(random, -1, 1) * bow;
  const middle = {
    x: (start.x + end.x) / 2 + across.x * swell + along.x * between(random, -amplitude, amplitude),
    y: (start.y + end.y) / 2 + across.y * swell + along.y * between(random, -amplitude, amplitude),
  };
  const steps = Math.max(4, Math.min(40, Math.round(length / 10)));
  return Array.from({ length: steps + 1 }, (_, index) => {
    const t = index / steps;
    const u = 1 - t;
    // A quadratic through the middle point, so the edge bows by `swell` there.
    const control = { x: 2 * middle.x - (start.x + end.x) / 2, y: 2 * middle.y - (start.y + end.y) / 2 };
    return {
      x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
      y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
    };
  });
}

/** One hand-drawn curve along a smooth run of the outline, steered through nudged waypoints. */
function handCurve(run: readonly Point2d[], closed: boolean, amplitude: number, random: Random): Point2d[] {
  const steered = waypoints(run, closed, closed ? random() : 0).map((point, index, all) => ({
    // The ends of an open run stay on their corners; everything between wanders.
    ...(!closed && (index === 0 || index === all.length - 1) ? { x: point.x + between(random, -amplitude, amplitude) / 2, y: point.y + between(random, -amplitude, amplitude) / 2 }
      : { x: point.x + between(random, -amplitude, amplitude) * 0.8, y: point.y + between(random, -amplitude, amplitude) * 0.8 }),
  }));
  return throughPoints(steered, closed, 6, closed ? 2 : 0);
}

/** The outline split where it turns sharply: the straight or smooth runs a hand would draw in one stroke each. */
function strokeRuns(outline: readonly Point2d[]): { points: Point2d[]; closed: boolean }[] {
  const count = outline.length;
  const corners: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const before = outline[(index + count - 1) % count]!;
    const here = outline[index]!;
    const after = outline[(index + 1) % count]!;
    const turn = Math.abs(Math.atan2(
      (here.x - before.x) * (after.y - here.y) - (here.y - before.y) * (after.x - here.x),
      (here.x - before.x) * (after.x - here.x) + (here.y - before.y) * (after.y - here.y),
    ));
    if (turn > CORNER_TURN) corners.push(index);
  }
  if (corners.length < 2) return [{ points: [...outline], closed: true }];
  return corners.map((corner, order) => {
    const next = corners[(order + 1) % corners.length]!;
    const points: Point2d[] = [];
    for (let index = corner; ; index = (index + 1) % count) {
      points.push(outline[index]!);
      if (index === next) break;
    }
    return { points, closed: false };
  });
}

/**
 * The outline as a hand would draw it, in the manner of a sketching tool: every straight edge is two slightly
 * different bowed strokes that run past their corners, and a smooth outline is two loops that overlap where the
 * pen closed them. Roughness 0 is the outline itself, closed. Open strokes only, so any renderer can draw them.
 */
export function roughStrokes(outline: readonly Point2d[], roughness: Roughness, seed: number): Stroke[] {
  if (roughness === 0 || outline.length < 3) return [{ points: outline, closed: true }];
  const random = seededRandom(seed);
  const xs = outline.map((point) => point.x);
  const ys = outline.map((point) => point.y);
  const smallest = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  // A tiny shape must stay a shape: nothing wanders further than an eighth of its short side.
  const amplitude = Math.min(roughness * JITTER_PER_STEP, smallest / 8);
  const strokes: Stroke[] = [];
  for (const run of strokeRuns(outline)) {
    for (let pass = 0; pass < 2; pass += 1) {
      const first = run.points[0]!;
      const last = run.points[run.points.length - 1]!;
      const straight = !run.closed && run.points.length === 2;
      const points = straight
        ? handLine(first, last, amplitude, Math.min(roughness * (0.5 + Math.hypot(last.x - first.x, last.y - first.y) * 0.007), smallest / 6), random)
        : handCurve(run.points, run.closed, amplitude, random);
      strokes.push({ points, closed: false });
    }
  }
  return strokes;
}

/** Parallel lines at `angle` (radians), one `gap` apart, clipped to the outline (even-odd, so a notch stays empty). */
function hatchAt(outline: readonly Point2d[], angle: number, gap: number): Segment[] {
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const flat = outline.map((point) => ({ x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos }));
  const top = Math.min(...flat.map((point) => point.y));
  const bottom = Math.max(...flat.map((point) => point.y));
  const back = (x: number, y: number): Point2d => ({ x: x * cos + y * sin, y: -x * sin + y * cos });
  const lines: Segment[] = [];
  for (let y = top + gap / 2; y < bottom; y += gap) {
    const crossings: number[] = [];
    flat.forEach((from, index) => {
      const to = flat[(index + 1) % flat.length]!;
      if ((from.y <= y) === (to.y <= y)) return;
      crossings.push(from.x + ((y - from.y) / (to.y - from.y)) * (to.x - from.x));
    });
    crossings.sort((a, b) => a - b);
    for (let pair = 0; pair + 1 < crossings.length; pair += 2) {
      lines.push([back(crossings[pair]!, y), back(crossings[pair + 1]!, y)]);
    }
  }
  return lines;
}

/** The lines of a hatched fill: one diagonal, or two crossing. Empty for a flat outline or a gap that is not positive. */
export function hatchSegments(outline: readonly Point2d[], pattern: Exclude<FillPattern, 'solid'>, gap: number): Segment[] {
  if (outline.length < 3 || !(gap > 0)) return [];
  const down = hatchAt(outline, Math.PI / 4, gap);
  return pattern === 'cross-hatch' ? [...down, ...hatchAt(outline, -Math.PI / 4, gap)] : down;
}
