import { Graphics } from 'pixi.js';
import { expect, it } from 'vitest';
import { createTestConnector, createTestDocument, createTestNode } from '../../testing/builders/documentBuilder';
import { PixiFocusOverlay } from './PixiFocusOverlay';

it('keeps the moving focus dashes on the rough connector instead of the straight route', () => {
  const start = createTestNode('a');
  const end = createTestNode('b', { transform: { ...start.transform, translation: { x: 400, y: 0 } } });
  const overlay = new PixiFocusOverlay();
  const frame = { nodeIds: [], connectorIds: ['edge'], tone: 'selection' } as const;

  // The connector layer holds the line, moving dashes, then labels.
  const flow = overlay.content.children[2]!.children[1]!;
  if (!(flow instanceof Graphics)) throw new Error('Expected a graphics layer for the focus dashes');

  const dashHeight = (roughness: 0 | 2) => {
    const edge = createTestConnector('edge', 'a', 'b', { appearance: { roughness } });
    const page = createTestDocument({ nodes: [start, end], connectors: [edge] }).pages[0]!;
    overlay.draw(page, frame, 1, 0xffffff);
    overlay.drawFlow(5);
    expect(flow.context.instructions.filter(({ action }) => action === 'stroke').length).toBeGreaterThan(1);
    return flow.getLocalBounds().height;
  };

  const cleanHeight = dashHeight(0);
  expect(dashHeight(2)).toBeGreaterThan(cleanHeight + 0.1);
});
