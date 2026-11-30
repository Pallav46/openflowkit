import { describe, expect, it } from 'vitest';
import type { Point2d } from '../geometry/types';
import { polylineLength } from '../geometry/polyline';
import { cleanConnectorPath, drawnConnectorPath, roughConnectorPath } from './sketchConnector';
import type { ConnectorPathCommand, ProjectedConnector } from './types';

const straight: readonly Point2d[] = [{ x: 0, y: 0 }, { x: 200, y: 0 }];
const elbow: readonly Point2d[] = [{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 90 }, { x: 260, y: 90 }];

const distanceToPath = (path: readonly Point2d[], point: Point2d) => Math.min(...path.slice(1).map((to, index) => {
  const from = path[index]!;
  const length2 = (to.x - from.x) ** 2 + (to.y - from.y) ** 2;
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - from.x) * (to.x - from.x) + (point.y - from.y) * (to.y - from.y)) / length2));
  return Math.hypot(point.x - (from.x + t * (to.x - from.x)), point.y - (from.y + t * (to.y - from.y)));
}));

describe('roughConnectorPath', () => {
  it('is the path itself at roughness 0', () => {
    expect(roughConnectorPath(elbow, 0, 1)).toEqual(elbow);
  });

  it('keeps both ends exactly where they were, so arrowheads stay on their nodes', () => {
    for (const path of [straight, elbow]) {
      for (const roughness of [1, 2] as const) {
        const rough = roughConnectorPath(path, roughness, 7);
        expect(rough[0]).toEqual(path[0]);
        expect(rough[rough.length - 1]).toEqual(path[path.length - 1]);
      }
    }
  });

  it('is one continuous line of many points that wobbles off the straight path', () => {
    const rough = roughConnectorPath(straight, 1, 3);
    expect(rough.length).toBeGreaterThan(10);
    expect(Math.max(...rough.map((point) => Math.abs(point.y)))).toBeGreaterThan(0.3);
  });

  it('is deterministic per seed and differs between seeds', () => {
    expect(roughConnectorPath(elbow, 1, 5)).toEqual(roughConnectorPath(elbow, 1, 5));
    expect(roughConnectorPath(elbow, 1, 5)).not.toEqual(roughConnectorPath(elbow, 1, 6));
  });

  it('strays only a few pixels, more at a higher roughness, and keeps the elbow where it is', () => {
    const reach = (roughness: 1 | 2) => Math.max(...roughConnectorPath(elbow, roughness, 9).map((point) => distanceToPath(elbow, point)));
    expect(reach(1)).toBeLessThan(3);
    expect(reach(2)).toBeLessThan(6);
    expect(reach(2)).toBeGreaterThan(reach(1) * 0.8);
    const rough = roughConnectorPath(elbow, 2, 9);
    expect(Math.min(...rough.map((point) => Math.hypot(point.x - 120, point.y - 0)))).toBeLessThan(6);
  });

  it('is a little longer than the straight path, never wildly', () => {
    const rough = roughConnectorPath(straight, 2, 4);
    expect(polylineLength(rough)).toBeGreaterThan(200);
    expect(polylineLength(rough)).toBeLessThan(215);
  });

  it('produces the same continuous line when a route repeats waypoints', () => {
    const [start, corner, turn, end] = elbow;
    const repeated = [start!, start!, corner!, corner!, turn!, end!, end!];
    expect(roughConnectorPath(repeated, 2, 7)).toEqual(roughConnectorPath(elbow, 2, 7));
  });

  it('leaves a very short path alone', () => {
    const stub = [{ x: 0, y: 0 }, { x: 4, y: 0 }];
    expect(roughConnectorPath(stub, 2, 1)).toEqual(stub);
    expect(roughConnectorPath([{ x: 3, y: 3 }], 2, 1)).toEqual([{ x: 3, y: 3 }]);
  });
});

describe('the path a connector is drawn along', () => {
  const line = (points: readonly Point2d[]): ConnectorPathCommand[] => points.map((point, index) => ({ kind: index ? 'line' : 'move', point }));
  const connector = (overrides: { points?: readonly Point2d[]; roughness?: 0 | 1 | 2; cornerRadius?: number; commands?: ConnectorPathCommand[] } = {}) => {
    const points = overrides.points ?? elbow;
    return {
      id: 'edge', commands: overrides.commands ?? line(points), samples: points,
      presentation: { roughness: overrides.roughness ?? 0, cornerRadius: overrides.cornerRadius ?? 0 },
    } as unknown as ProjectedConnector;
  };

  it('rounds the corners of a straight-segment route, and leaves a curve on its own samples', () => {
    expect(cleanConnectorPath(connector({ cornerRadius: 0 }))).toEqual(elbow);
    expect(cleanConnectorPath(connector({ cornerRadius: 12 })).length).toBeGreaterThan(elbow.length);
    const curve = [{ x: 0, y: 0 }, { x: 40, y: 20 }, { x: 80, y: 20 }, { x: 120, y: 0 }];
    const cubic: ConnectorPathCommand[] = [{ kind: 'move', point: curve[0]! }, { kind: 'cubic', control1: curve[1]!, control2: curve[2]!, point: curve[3]! }];
    expect(cleanConnectorPath(connector({ points: curve, commands: cubic, cornerRadius: 12 }))).toEqual(curve);
  });

  it('is the clean path at roughness 0 and a wobble of it, ends fixed, otherwise, the same each time', () => {
    const crisp = connector({ cornerRadius: 12 });
    expect(drawnConnectorPath(crisp)).toEqual(cleanConnectorPath(crisp));
    const rough = connector({ cornerRadius: 12, roughness: 2 });
    const clean = cleanConnectorPath(rough);
    const drawn = drawnConnectorPath(rough);
    expect(drawn).not.toEqual(clean);
    expect(drawn[0]).toEqual(clean[0]);
    expect(drawn[drawn.length - 1]).toEqual(clean[clean.length - 1]);
    expect(drawnConnectorPath(rough)).toEqual(drawn);
    expect(drawnConnectorPath({ ...rough, id: 'other' })).not.toEqual(drawn);
  });
});
