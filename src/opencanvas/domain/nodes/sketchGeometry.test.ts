import { describe, expect, it } from 'vitest';
import type { Point2d } from '../geometry/types';
import { hashString, hatchSegments, roughStrokes, seededRandom } from './sketchGeometry';

const square: readonly Point2d[] = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
// An L: the notch is the square x 50..100, y 50..100.
const ell: readonly Point2d[] = [
  { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 50, y: 50 }, { x: 50, y: 100 }, { x: 0, y: 100 },
];

describe('hashString and seededRandom', () => {
  it('hash the same text to the same seed and different text to another', () => {
    expect(hashString('node-1')).toBe(hashString('node-1'));
    expect(hashString('node-1')).not.toBe(hashString('node-2'));
  });

  it('replay one sequence per seed, inside [0, 1)', () => {
    const first = seededRandom(7);
    const second = seededRandom(7);
    const values = Array.from({ length: 50 }, () => first());
    expect(values).toEqual(Array.from({ length: 50 }, () => second()));
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(new Set(values).size).toBeGreaterThan(40);
  });
});

describe('roughStrokes', () => {
  const distanceToOutline = (outline: readonly Point2d[], point: Point2d) => Math.min(...outline.map((from, index) => {
    const to = outline[(index + 1) % outline.length]!;
    const length2 = (to.x - from.x) ** 2 + (to.y - from.y) ** 2;
    const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - from.x) * (to.x - from.x) + (point.y - from.y) * (to.y - from.y)) / length2));
    return Math.hypot(point.x - (from.x + t * (to.x - from.x)), point.y - (from.y + t * (to.y - from.y)));
  }));
  const circle: Point2d[] = Array.from({ length: 48 }, (_, index) => ({
    x: 60 + 60 * Math.cos((index / 48) * Math.PI * 2), y: 40 + 40 * Math.sin((index / 48) * Math.PI * 2),
  }));

  it('is the outline itself, closed, at roughness 0', () => {
    expect(roughStrokes(square, 0, 1)).toEqual([{ points: square, closed: true }]);
  });

  it('draws every straight edge twice, as open bowed strokes of many points', () => {
    const strokes = roughStrokes(square, 1, 5);
    expect(strokes).toHaveLength(8);
    for (const stroke of strokes) {
      expect(stroke.closed).toBe(false);
      expect(stroke.points.length).toBeGreaterThan(4);
    }
  });

  it('draws a smooth outline as two overlapping loops, not one polygon', () => {
    const strokes = roughStrokes(circle, 1, 5);
    expect(strokes).toHaveLength(2);
    for (const stroke of strokes) {
      expect(stroke.points.length).toBeGreaterThan(20);
      // A hand does not close a loop exactly: it runs past its start.
      const first = stroke.points[0]!;
      const last = stroke.points[stroke.points.length - 1]!;
      expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeGreaterThan(0.1);
    }
  });

  it('is deterministic per seed and differs between seeds', () => {
    expect(roughStrokes(square, 1, 5)).toEqual(roughStrokes(square, 1, 5));
    expect(roughStrokes(square, 1, 5)).not.toEqual(roughStrokes(square, 1, 6));
    expect(roughStrokes(circle, 2, 5)).toEqual(roughStrokes(circle, 2, 5));
  });

  it('stays close to the true outline, and strays further at a higher roughness', () => {
    const reach = (outline: readonly Point2d[], roughness: 1 | 2) => Math.max(...roughStrokes(outline, roughness, 3)
      .flatMap((stroke) => stroke.points).map((point) => distanceToOutline(outline, point)));
    for (const outline of [square, circle]) {
      expect(reach(outline, 1)).toBeLessThan(5);
      expect(reach(outline, 2)).toBeLessThan(10);
      expect(reach(outline, 2)).toBeGreaterThan(reach(outline, 1) * 0.8);
    }
    expect(reach(square, 1)).toBeGreaterThan(0.3);
  });

  it('lets a stroke run past its corner, as a hand does', () => {
    const ends = roughStrokes(square, 2, 11).flatMap((stroke) => [stroke.points[0]!, stroke.points[stroke.points.length - 1]!]);
    expect(ends.some((point) => point.x < -0.5 || point.x > 100.5 || point.y < -0.5 || point.y > 100.5)).toBe(true);
  });

  it('keeps a tiny shape recognisable', () => {
    const tiny = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }];
    for (const stroke of roughStrokes(tiny, 2, 9)) {
      for (const point of stroke.points) {
        expect(point.x).toBeGreaterThan(-3);
        expect(point.x).toBeLessThan(9);
        expect(point.y).toBeGreaterThan(-3);
        expect(point.y).toBeLessThan(9);
      }
    }
  });
});

describe('hatchSegments', () => {
  const inside = (outline: readonly Point2d[], point: Point2d) => {
    let hit = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const a = outline[i]!;
      const b = outline[j]!;
      if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
    }
    return hit;
  };

  it('fills a square with parallel diagonal lines about one gap apart', () => {
    const lines = hatchSegments(square, 'hachure', 10);
    expect(lines.length).toBeGreaterThan(12);
    expect(lines.length).toBeLessThan(22);
    for (const [from, to] of lines) {
      expect(Math.abs(Math.abs(to.x - from.x) - Math.abs(to.y - from.y))).toBeLessThan(0.01);
      for (const point of [from, to]) {
        expect(point.x).toBeGreaterThanOrEqual(-0.01);
        expect(point.x).toBeLessThanOrEqual(100.01);
        expect(point.y).toBeGreaterThanOrEqual(-0.01);
        expect(point.y).toBeLessThanOrEqual(100.01);
      }
    }
  });

  it('cross-hatch draws both diagonals', () => {
    expect(hatchSegments(square, 'cross-hatch', 10).length).toBe(hatchSegments(square, 'hachure', 10).length * 2);
  });

  it('never draws across a notch of a concave shape', () => {
    for (const [from, to] of hatchSegments(ell, 'cross-hatch', 8)) {
      for (const t of [0.1, 0.5, 0.9]) {
        const point = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
        const clear = !(point.x > 50.5 && point.y > 50.5);
        expect(clear, `${point.x},${point.y}`).toBe(true);
        expect(inside(ell, point) || point.x <= 0.01 || point.y <= 0.01 || point.x >= 99.99).toBe(true);
      }
    }
  });

  it('splits a hatch line into both arms of a U without bridging the opening', () => {
    // Rotate the U by 45° to make a hatch row cut straight across both arms.
    const outline = [[0, 0], [60, 0], [60, 60], [40, 60], [40, 20], [20, 20], [20, 60], [0, 60]]
      .map(([x, y]) => ({ x: x! - y!, y: x! + y! }));
    const acrossOpening = hatchSegments(outline, 'hachure', 10 * Math.SQRT2)
      .filter(([from, to]) => [from, to].every(({ x, y }) => Math.abs((y - x) / 2 - 35) < 1e-6))
      .map((segment) => segment.map(({ x, y }) => (x + y) / 2));

    expect(acrossOpening).toHaveLength(2);
    const intervals = acrossOpening.map(([start, end]) => [Math.min(start!, end!), Math.max(start!, end!)]).sort((a, b) => a[0]! - b[0]!);
    expect(intervals[0]).toEqual([expect.closeTo(0), expect.closeTo(20)]);
    expect(intervals[1]).toEqual([expect.closeTo(40), expect.closeTo(60)]);
  });

  it('is empty for an outline with no area and a gap that is not positive', () => {
    expect(hatchSegments([{ x: 0, y: 0 }, { x: 10, y: 0 }], 'hachure', 8)).toEqual([]);
    expect(hatchSegments(square, 'hachure', 0)).toEqual([]);
  });
});
