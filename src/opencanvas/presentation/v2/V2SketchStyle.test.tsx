import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestConnector, createTestDocument, createTestNode } from '../../testing/builders/documentBuilder';
import { V2ConnectorStyle } from './V2ConnectorStyle';
import { V2NodeStylePanels } from './V2NodeStyle';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => vi.unstubAllGlobals());

function openPanel(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function renderNodeStyle(nodes: ReturnType<typeof createTestNode>[]) {
  const page = createTestDocument({ nodes }).pages[0]!;
  const commit = vi.fn();
  const onCommitted = vi.fn();
  render(<V2NodeStylePanels page={page} nodeIds={nodes.map(({ id }) => id)}
    commit={commit} onCommitted={onCommitted} onPreview={vi.fn()} onRemoveIcons={vi.fn()} onSetIcon={vi.fn()} />);
  return { commit, onCommitted };
}

describe('hand-drawn style controls', () => {
  it('shows no checked choice for mixed patterns and applies one style command to both shapes', () => {
    const { commit, onCommitted } = renderNodeStyle([
      createTestNode('plain', { appearance: { fill: '#a5d8ff' } }),
      createTestNode('hatched', { appearance: { fillStyle: 'hachure', roughness: 2 } }),
    ]);
    openPanel('Fill');
    const pattern = within(screen.getByRole('radiogroup', { name: 'Fill pattern' }));
    expect(pattern.queryByRole('radio', { checked: true })).toBeNull();

    fireEvent.click(pattern.getByRole('radio', { name: 'Cross' }));

    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'batch',
      commands: [
        expect.objectContaining({ after: expect.objectContaining({ id: 'plain', appearance: { fill: '#a5d8ff', fillStyle: 'cross-hatch' } }) }),
        expect.objectContaining({ after: expect.objectContaining({ id: 'hatched', appearance: { fillStyle: 'cross-hatch', roughness: 2 } }) }),
      ],
    }));
    expect(onCommitted).toHaveBeenCalledWith({ fillStyle: 'cross-hatch' });
  });

  it('hides both sketch controls when the selection includes a section', () => {
    renderNodeStyle([createTestNode('shape'), createTestNode('section', { kind: 'section' })]);
    openPanel('Fill');
    expect(screen.queryByRole('radiogroup', { name: 'Fill pattern' })).toBeNull();
    openPanel('Outline');
    expect(screen.queryByRole('radiogroup', { name: 'Outline sketch' })).toBeNull();
  });

  it('resets a rough connector to numeric zero and keeps its dash style', () => {
    const connector = createTestConnector('edge', 'a', 'b', { appearance: { roughness: 2, dashPattern: 'dashed' } });
    const page = createTestDocument({ nodes: [createTestNode('a'), createTestNode('b')], connectors: [connector] }).pages[0]!;
    const commit = vi.fn();
    const onCommitted = vi.fn();
    render(<V2ConnectorStyle page={page} connectorId={connector.id} commit={commit} onCommitted={onCommitted} />);
    openPanel('Line');
    const sketch = within(screen.getByRole('radiogroup', { name: 'Line sketch' }));
    expect(sketch.getByRole('radio', { name: 'Rough', checked: true })).toBeTruthy();

    fireEvent.click(sketch.getByRole('radio', { name: 'Clean' }));

    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'set-connector', before: connector, after: { ...connector, appearance: { roughness: 0, dashPattern: 'dashed' } },
    }));
    expect(onCommitted).toHaveBeenCalledWith({ roughness: 0 });
  });
});
