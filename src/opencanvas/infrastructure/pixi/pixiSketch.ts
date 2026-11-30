import type { Graphics } from 'pixi.js';
import { applyMatrixToPoint } from '../../domain/geometry/matrix';
import type { Matrix2d, Point2d } from '../../domain/geometry/types';
import type { NodeStyle } from '../../domain/nodes/nodeStyle';
import { HATCH_WIDTH, type SketchShape } from '../../domain/nodes/sketchShape';
import { pixiPaintColor } from './pixiColor';
import { drawDashedPath } from './PixiConnectorRenderer';

export interface SketchPaint {
  readonly fill: number;
  /** Fill alpha with the node's opacity already folded in. */
  readonly fillAlpha: number;
  readonly stroke: number;
  readonly strokeAlpha: number;
  /** The node's opacity, for the hatch. */
  readonly alpha: number;
}

/** A hand-drawn shape: the flat fill or the hatch under it, then its edge strokes, dashed when the style says so. */
export function drawPixiSketch(
  graphics: Graphics,
  sketch: SketchShape,
  style: NodeStyle,
  matrix: Matrix2d,
  paint: SketchPaint
): void {
  const toScreen = (points: readonly Point2d[]) => points.map((point) => applyMatrixToPoint(matrix, point));
  if (sketch.flood) {
    graphics.poly(toScreen(sketch.outline).flatMap((point) => [point.x, point.y])).fill({ color: paint.fill, alpha: paint.fillAlpha });
  }
  if (sketch.hatch.length) {
    const ink = pixiPaintColor(sketch.ink, paint.stroke);
    for (const [from, to] of sketch.hatch) {
      const a = applyMatrixToPoint(matrix, from);
      const b = applyMatrixToPoint(matrix, to);
      graphics.moveTo(a.x, a.y).lineTo(b.x, b.y);
    }
    graphics.stroke({ color: ink.color, width: HATCH_WIDTH, alpha: paint.alpha * ink.alpha });
  }
  if (style.strokeWidth <= 0) return;
  const edges = sketch.strokes.map(({ points, closed }) => ({ points: toScreen(points), closed }));
  if (style.dash.length) {
    for (const { points, closed } of edges) {
      drawDashedPath(graphics, closed ? [...points, points[0]!] : points, {
        color: `#${paint.stroke.toString(16).padStart(6, '0')}`, width: style.strokeWidth,
        opacity: paint.strokeAlpha, dash: style.dash,
      });
    }
    return;
  }
  for (const { points, closed } of edges) {
    if (closed) graphics.poly(points.flatMap((point) => [point.x, point.y]));
    else {
      graphics.moveTo(points[0]!.x, points[0]!.y);
      for (const point of points.slice(1)) graphics.lineTo(point.x, point.y);
    }
  }
  graphics.stroke({
    color: paint.stroke, width: style.strokeWidth, alpha: paint.strokeAlpha,
    join: edges.some(({ closed }) => !closed) ? 'round' : 'miter',
  });
}
