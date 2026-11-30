import { describe, expect, it } from 'vitest';
import type { Point2d } from '../geometry/types';
import type { NodeStyle } from './nodeStyle';
import { sketchShape } from './sketchShape';

const square: readonly Point2d[] = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
const base = { fill: '#a5d8ff', stroke: '#1e3a5f', strokeWidth: 1.5, fillStyle: 'solid', roughness: 0 } as NodeStyle;

describe('sketchShape', () => {
  it('is null for a crisp, flat shape, so the renderers keep their plain path', () => {
    expect(sketchShape(square, base, 'a')).toBeNull();
  });

  it('draws the edge as hand strokes by roughness, the same way for the same id, over the true outline', () => {
    const rough = sketchShape(square, { ...base, roughness: 1 }, 'a')!;
    expect(rough.outline).toEqual(square);
    expect(rough.strokes).toHaveLength(8);
    expect(rough.hatch).toEqual([]);
    expect(sketchShape(square, { ...base, roughness: 1 }, 'a')!.strokes).toEqual(rough.strokes);
    expect(sketchShape(square, { ...base, roughness: 1 }, 'b')!.strokes).not.toEqual(rough.strokes);
  });

  it('keeps the crisp edge as one closed stroke when only the fill is hatched', () => {
    expect(sketchShape(square, { ...base, fillStyle: 'hachure' }, 'a')!.strokes).toEqual([{ points: square, closed: true }]);
  });

  it('hatches instead of flooding, in an ink between the fill and the outline colour', () => {
    const hatched = sketchShape(square, { ...base, fillStyle: 'hachure' }, 'a')!;
    expect(hatched.flood).toBe(false);
    expect(hatched.hatch.length).toBeGreaterThan(5);
    expect(hatched.ink).not.toBe(base.fill);
    expect(hatched.ink).not.toBe(base.stroke);
    expect(sketchShape(square, { ...base, fillStyle: 'cross-hatch' }, 'a')!.hatch.length).toBe(hatched.hatch.length * 2);
  });

  it('takes the outline colour as the ink when the fill is transparent, and the fill when the outline is', () => {
    expect(sketchShape(square, { ...base, fill: 'transparent', fillStyle: 'hachure' }, 'a')!.ink).toBe('#1e3a5f');
    expect(sketchShape(square, { ...base, stroke: 'transparent', fillStyle: 'hachure' }, 'a')!.ink).toBe('#a5d8ff');
  });

  it('reads an 8-digit fill like its 6-digit colour', () => {
    expect(sketchShape(square, { ...base, fill: '#a5d8ffff', fillStyle: 'hachure' }, 'a')!.ink)
      .toBe(sketchShape(square, { ...base, fillStyle: 'hachure' }, 'a')!.ink);
  });

  it('keeps a flat fill in a shape too small to hold a hatch line', () => {
    const tiny = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    const small = sketchShape(tiny, { ...base, fillStyle: 'hachure' }, 'a')!;
    expect(small.hatch).toEqual([]);
    expect(small.flood).toBe(true);
  });
});
