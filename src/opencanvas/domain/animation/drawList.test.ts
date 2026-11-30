import { describe, expect, it } from 'vitest';
import { createTestConnector, createTestDocument, createTestNode } from '../../testing/builders/documentBuilder';
import type { ScenePage } from '../document/types';
import type { FrameState } from './types';
import { frameDrawList, type DrawOp, type DrawPathOp, type DrawTextOp } from './drawList';

const VIEW_BOX = { x: -24, y: -24, width: 400, height: 300 };

function frameOf(
  nodes: FrameState['nodes'] = {}, connectors: FrameState['connectors'] = {},
  camera: FrameState['camera'] = null,
): FrameState {
  return { timeMs: 0, durationMs: 1000, activeStepIndex: 0, nodes, connectors, camera };
}

function pageOf(options: Parameters<typeof createTestDocument>[0]): ScenePage {
  return createTestDocument(options).pages[0]!;
}

const kinds = (ops: readonly DrawOp[]): readonly string[] => ops.map((op) => op.kind);
const paths = (ops: readonly DrawOp[]): readonly DrawPathOp[] =>
  ops.filter((op): op is DrawPathOp => op.kind === 'path');
const texts = (ops: readonly DrawOp[]): readonly DrawTextOp[] =>
  ops.filter((op): op is DrawTextOp => op.kind === 'text');

describe('frame draw list', () => {
  it('paints the themed background first and nothing else on an empty page', () => {
    const ops = frameDrawList(pageOf({}), frameOf(), 'light', VIEW_BOX);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ kind: 'rect', fill: { color: '#ffffff' }, transform: { tx: 0, ty: 0 } });
    expect(frameDrawList(pageOf({}), frameOf(), 'dark', VIEW_BOX)[0]).toMatchObject({ fill: { color: '#191b19' } });
  });

  it('draws a node as its outline then its label, in node-local coordinates', () => {
    const node = createTestNode('a', { size: { width: 100, height: 50 }, content: { label: 'Alpha', shape: 'rectangle' } });
    const ops = frameDrawList(pageOf({ nodes: [node] }), frameOf(), 'light', VIEW_BOX);
    expect(kinds(ops)).toEqual(['rect', 'path', 'text']);
    const [outline] = paths(ops);
    expect(outline!.commands[0]).toEqual({ kind: 'move', point: { x: 0, y: 0 } });
    expect(outline!.closed).toBe(true);
    const [label] = texts(ops);
    expect(label).toMatchObject({ text: 'Alpha', x: 50, y: 25, align: 'center', baseline: 'middle' });
  });

  it('draws a hatched, sketchy shape as its hatch lines, then its wobbled outline with no flat fill, as the canvas does', () => {
    const shape = (appearance: Record<string, unknown>) => frameDrawList(pageOf({ nodes: [createTestNode('a', {
      size: { width: 120, height: 80 }, content: { label: 'A', shape: 'rectangle' },
      appearance: { fill: '#a5d8ff', stroke: '#1e3a5f', ...appearance } as never,
    })] }), frameOf(), 'light', VIEW_BOX);

    const crisp = paths(shape({}));
    expect(crisp).toHaveLength(1);
    expect(crisp[0]!.fill).toMatchObject({ color: '#a5d8ff' });
    expect(crisp[0]!.commands).toHaveLength(4);

    const [hatch, edge] = paths(shape({ fillStyle: 'hachure', roughness: 1 }));
    expect(hatch).toMatchObject({ closed: false, fill: null, strokeWidth: 1.25 });
    expect(hatch!.stroke!.color).not.toBe('#1e3a5f');
    expect(hatch!.commands.filter(({ kind }) => kind === 'move').length).toBeGreaterThan(5);
    // The edge is open hand strokes, two per side, round-joined, with no fill of its own.
    expect(edge).toMatchObject({ closed: false, fill: null, lineJoin: 'round', stroke: { color: '#1e3a5f' } });
    expect(edge!.commands.filter(({ kind }) => kind === 'move')).toHaveLength(8);

    // Hatch alone keeps the crisp closed edge; wobble alone keeps the flat fill, under its strokes.
    expect(paths(shape({ fillStyle: 'hachure' }))[1]).toMatchObject({ closed: true, fill: null });
    const [flat, strokes] = paths(shape({ roughness: 2 }));
    expect(flat).toMatchObject({ closed: true, fill: { color: '#a5d8ff' }, stroke: null });
    expect(strokes).toMatchObject({ closed: false, fill: null });
  });

  it('draws a rough arrow as one wobbled line, and its draw-on runs the length of that line', () => {
    const arrow = (roughness: 0 | 2, drawProgress?: number) => frameDrawList(pageOf({
      nodes: [createTestNode('a'), createTestNode('b', { transform: { translation: { x: 300, y: 0 }, rotationRadians: 0, scale: { x: 1, y: 1 } } })],
      connectors: [createTestConnector('edge', 'a', 'b', { route: { kind: 'direct', ownership: 'automatic' }, appearance: { roughness } as never })],
    }), frameOf({}, drawProgress === undefined ? {} : { edge: { opacity: 1, drawProgress } as never }), 'light', VIEW_BOX);
    const line = (roughness: 0 | 2, drawProgress?: number) => paths(arrow(roughness, drawProgress)).find((op) => op.closed === false && op.fill === null && op.strokeWidth === 1.75)!;
    expect(line(0).commands).toHaveLength(2);
    const rough = line(2);
    expect(rough.commands.filter(({ kind }) => kind === 'move')).toHaveLength(1);
    expect(rough.commands.length).toBeGreaterThan(20);
    expect(rough.commands[0]).toEqual(line(0).commands[0]);
    expect(rough.commands.at(-1)).toEqual(line(0).commands.at(-1));
    // Drawing on: one dash as long as the whole wobbled line, not the straight one.
    const points = rough.commands.map((command) => (command as { point: { x: number; y: number } }).point);
    const length = points.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - points[index]!.x, point.y - points[index]!.y), 0);
    expect(line(2, 0.5).dash[0]).toBeCloseTo(length, 3);
    expect(line(2, 0.5).dash[0]).toBeGreaterThan(line(0, 0.5).dash[0]!);
  });

  it('draws a label that wraps by its sizing policy in the lines the canvas wraps it to', () => {
    const policy = { version: 1, mode: 'fixed', minSize: { width: 24, height: 24 }, maxSize: { width: 1600, height: 1200 }, overflow: 'wrap', clipContent: false, maxLines: 4 };
    const node = createTestNode('a', {
      size: { width: 260, height: 80 },
      content: { label: 'Validate the incoming payment request', shape: 'rectangle', sizingPolicy: policy },
    });
    const labels = texts(frameDrawList(pageOf({ nodes: [node] }), frameOf(), 'light', VIEW_BOX));
    expect(labels.map((op) => op.text)).toEqual(['Validate the incoming payment', 'request']);
    expect(labels[1]!.y - labels[0]!.y).toBeCloseTo(16.8);
    expect((labels[0]!.y + labels[1]!.y) / 2).toBeCloseTo(40);
  });

  it('bakes the frame opacity, the pop scale about the node centre and the camera', () => {
    const node = createTestNode('a', { size: { width: 100, height: 50 } });
    const frame = frameOf({ a: { opacity: 0.5, scale: 0.92, drawProgress: 1 } }, {}, { x: 0, y: 0, width: 100, height: 50 });
    const ops = frameDrawList(pageOf({ nodes: [node] }), frame, 'light', VIEW_BOX);
    const [outline] = paths(ops);
    // pop about (50, 25), then the camera fit (scale 4, tx -24, ty 26).
    expect(outline!.opacity).toBe(0.5);
    expect(outline!.transform.a).toBeCloseTo(3.68);
    expect(outline!.transform.tx).toBeCloseTo(-8);
    expect(outline!.transform.ty).toBeCloseTo(34);
    expect(ops[0]).toMatchObject({ kind: 'rect', transform: { a: 1, tx: 0, ty: 0 } });
  });

  it('marks a chart page as a fallback frame', () => {
    const chart = createTestNode('chart-1', { kind: 'chart', content: { chart: 'bar' } });
    expect(frameDrawList(pageOf({ nodes: [chart] }), frameOf(), 'light', VIEW_BOX)).toEqual([{ kind: 'fallback' }]);
  });

  it('marks an ink page as a fallback frame but not a hidden one', () => {
    const pen = createTestNode('pen-1', {
      kind: 'pen', content: { points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] },
    });
    expect(frameDrawList(pageOf({ nodes: [pen] }), frameOf(), 'light', VIEW_BOX)).toEqual([{ kind: 'fallback' }]);
    const hidden = createTestNode('pen-2', {
      kind: 'pen', content: { points: [{ x: 0, y: 0 }, { x: 10, y: 10 }], sectionHidden: true },
    });
    expect(kinds(frameDrawList(pageOf({ nodes: [hidden] }), frameOf(), 'light', VIEW_BOX))).toEqual(['rect']);
  });

  it('draws containers as a plain rectangle with their title in the header band', () => {
    const group = createTestNode('g', {
      kind: 'section', size: { width: 200, height: 120 }, content: { label: 'Boundary' },
    });
    const ops = frameDrawList(pageOf({ nodes: [group] }), frameOf(), 'light', VIEW_BOX);
    expect(kinds(ops)).toEqual(['rect', 'path', 'text']);
    expect(paths(ops)[0]!.commands).toHaveLength(4);
    // Where the canvas draws it: 16px in, centred in the 40px title band.
    expect(texts(ops)[0]).toMatchObject({ text: 'Boundary', align: 'start', x: 16, y: 20 });
  });

  it('layers containers under the connectors and every other node over them, as the file does', () => {
    const at = (x: number, y: number) => ({ ...createTestNode('x').transform, translation: { x, y } });
    const group = createTestNode('g', { kind: 'section', zIndex: 0, size: { width: 200, height: 400 }, transform: at(0, 0) });
    const a = createTestNode('a', { zIndex: 1, size: { width: 100, height: 50 }, transform: at(50, 60), content: { shape: 'rectangle' } });
    const b = createTestNode('b', { zIndex: 1, size: { width: 100, height: 50 }, transform: at(50, 260), content: { shape: 'rectangle' } });
    const page = pageOf({ nodes: [group, a, b], connectors: [createTestConnector('a->b', 'a', 'b')] });
    const ops = paths(frameDrawList(page, frameOf(), 'light', VIEW_BOX));
    // The container's outline, then the line (stroke only, slate), then the two node outlines.
    expect(ops[0]!.commands).toHaveLength(4);
    expect(ops[1]).toMatchObject({ fill: null, stroke: { color: '#64748b' } });
    expect(ops.slice(2).every((op) => op.fill !== null || op.stroke?.color !== '#64748b')).toBe(true);
  });

  it('marks a text node page as a fallback frame', () => {
    const text = createTestNode('t', { kind: 'text', content: { label: 'note' } });
    expect(frameDrawList(pageOf({ nodes: [text] }), frameOf(), 'light', VIEW_BOX)).toEqual([{ kind: 'fallback' }]);
  });

  it('draws connectors before nodes, with draw-on as a unit dash', () => {
    const a = createTestNode('a', { transform: { ...createTestNode('x').transform, translation: { x: 0, y: 0 } } });
    const b = createTestNode('b', { size: { width: 100, height: 50 }, transform: { ...createTestNode('x').transform, translation: { x: 0, y: 200 } } });
    const edge = createTestConnector('a->b', 'a', 'b', {
      labels: [{ id: 'l', text: 'POST', pathRatio: 0.5, offset: { x: 0, y: 0 }, metadata: {} }],
    });
    const page = pageOf({ nodes: [a, b], connectors: [edge] });
    const ops = frameDrawList(page, frameOf({}, { 'a->b': { opacity: 1, scale: 1, drawProgress: 0.25 } }), 'light', VIEW_BOX);
    expect(ops.slice(1, 4).map((op) => op.kind)).toEqual(['path', 'rect', 'text']);
    const [path] = paths(ops);
    // The route runs from a's bottom (50, 50) to b's top (50, 200): length 150.
    expect(path!.dash).toEqual([150, 150]);
    expect(path!.dashOffset).toBeCloseTo((1 - 0.25) * 150);
    expect(path!.stroke).toMatchObject({ color: '#64748b', alpha: 1 });
    // The label sits on a white plate, centred on the line, as on the canvas.
    expect(ops[2]).toMatchObject({ kind: 'rect', fill: { color: '#ffffff' }, radius: 4 });
    expect(texts(ops)[0]).toMatchObject({ text: 'POST', fontSize: 12, color: '#334155', baseline: 'middle' });
  });

  it.each([0, 2])('carries the pulse phase as a travelling dash at roughness %i', (roughness) => {
    const a = createTestNode('a', { transform: { ...createTestNode('x').transform, translation: { x: 0, y: 0 } } });
    const b = createTestNode('b', { transform: { ...createTestNode('x').transform, translation: { x: 0, y: 200 } } });
    const edge = createTestConnector('a->b', 'a', 'b', { appearance: { roughness, dashPattern: 'dashed' } });
    const ops = frameDrawList(pageOf({ nodes: [a, b], connectors: [edge] }),
      frameOf({}, { 'a->b': { opacity: 1, scale: 1, drawProgress: 0.25, pulsePhase: 0.5 } }), 'light', VIEW_BOX);
    const [path] = paths(ops);
    expect(path!.commands.filter(({ kind }) => kind === 'move')).toHaveLength(1);
    expect(path!.commands.length > 2).toBe(roughness > 0);
    // Pixels, not a fraction of the path: every connector's light is the same size and speed.
    expect(path!.dash).toEqual([8, 6]);
    expect(path!.dashOffset).toBeCloseTo(-21);
  });

  it('draws markers with the shared glyph geometry', () => {
    const a = createTestNode('a', { transform: { ...createTestNode('x').transform, translation: { x: 0, y: 0 } } });
    const b = createTestNode('b', { transform: { ...createTestNode('x').transform, translation: { x: 0, y: 200 } } });
    const edge = createTestConnector('a->b', 'a', 'b', { appearance: { markerEnd: 'arrow' } });
    const ops = frameDrawList(pageOf({ nodes: [a, b], connectors: [edge] }), frameOf(), 'light', VIEW_BOX);
    const markers = paths(ops).slice(1, 2);
    expect(markers).toHaveLength(1);
    expect(markers[0]!.commands).toHaveLength(3);
    expect(markers[0]!.lineJoin).toBe('round');
  });

  // Found 2026-10-11: a video frame drew a hollow circle unfilled, so the line showed through it.
  it('fills a hollow marker with the page, as the canvas and the SVG do', () => {
    const a = createTestNode('a', { transform: { ...createTestNode('x').transform, translation: { x: 0, y: 0 } } });
    const b = createTestNode('b', { transform: { ...createTestNode('x').transform, translation: { x: 0, y: 200 } } });
    const edge = createTestConnector('a->b', 'a', 'b', { appearance: { markerEnd: 'circle' } });
    for (const [theme, page] of [['light', '#ffffff'], ['dark', '#191b19']] as const) {
      const ops = frameDrawList(pageOf({ nodes: [a, b], connectors: [edge] }), frameOf(), theme, VIEW_BOX);
      expect(ops.find((op) => op.kind === 'rect' && op.radius === 4 && op.width === 8)).toMatchObject({ fill: { color: page } });
    }
  });

  it('skips hidden nodes and their connectors', () => {
    const visible = createTestNode('visible');
    const hidden = createTestNode('hidden', { content: { label: 'hidden', sectionHidden: true } });
    const page = pageOf({ nodes: [visible, hidden], connectors: [createTestConnector('e', 'hidden', 'visible')] });
    const ops = frameDrawList(page, frameOf(), 'light', VIEW_BOX);
    expect(paths(ops)).toHaveLength(1);
    expect(texts(ops).map((op) => op.text)).toEqual(['visible']);
  });
});
