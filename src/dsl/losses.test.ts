import { describe, expect, it } from 'vitest';
import { createTestConnector, createTestNode } from '../opencanvas/testing/builders/documentBuilder';
import { serializeLosses } from './losses';

const frame = createTestNode('frame', { kind: 'section' });

describe('serializeLosses for hand-drawn styles', () => {
  it('reports only the non-default keys and numbers connectors by their place in the scene', () => {
    const nodes = [
      createTestNode('hatch', { content: { label: 'Hatched box' }, appearance: { fillStyle: 'cross-hatch', roughness: 0 } }),
      createTestNode('rough', { content: {}, appearance: { fillStyle: 'solid', roughness: 2 } }),
      createTestNode('both', { content: { label: 'Both' }, appearance: { fillStyle: 'hachure', roughness: 1 } }),
    ];
    const connectors = [
      createTestConnector('clean', 'hatch', 'rough', { appearance: { roughness: 0 } }),
      createTestConnector('rough-edge', 'rough', 'both', { appearance: { roughness: 2 } }),
    ];

    expect(serializeLosses({ frame, nodes, connectors })).toEqual([
      'Hatched box: hand-drawn style (fillStyle) is not in the language',
      'rough: hand-drawn style (roughness) is not in the language',
      'Both: hand-drawn style (fillStyle, roughness) is not in the language',
      'connector 2: hand-drawn style (roughness) is not in the language',
    ]);
  });

  it('treats explicit Solid and Clean the same as absent settings', () => {
    const nodes = [
      createTestNode('defaults', { appearance: {} }),
      createTestNode('clean', { appearance: { fillStyle: 'solid', roughness: 0 } }),
    ];
    const connectors = [
      createTestConnector('implicit', 'defaults', 'clean', { appearance: {} }),
      createTestConnector('explicit', 'clean', 'defaults', { appearance: { roughness: 0 } }),
    ];

    expect(serializeLosses({ frame, nodes, connectors })).toEqual([]);
  });
});
