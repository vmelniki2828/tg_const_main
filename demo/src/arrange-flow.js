import dagre from '@dagrejs/dagre';
import { nodeWidth, nodeHeight } from './flow-geometry.js';
import { connectedGroups, flowLinks } from './flow-links.js';

const gutter = 42;
const groupGap = 100;

export function arrangeBlocks(blocks) {
  const byId = new Map(blocks.map(block => [block.id, block]));
  const positions = new Map();
  const singles = [];
  let top = gutter;

  for (const group of connectedGroups(blocks)) {
    const root = byId.get(group[0]);
    if (group.length === 1 && root.type !== 'start') {
      singles.push(root.id);
      continue;
    }

    const graph = new dagre.graphlib.Graph();
    graph.setGraph({ rankdir: 'LR', ranksep: 115, nodesep: 32 });
    graph.setDefaultEdgeLabel(() => ({}));
    for (const id of group) {
      const buttons = byId.get(id).buttons.length;
      const height = 110 + Math.min(buttons, 4) * 21;
      graph.setNode(id, { width: nodeWidth, height });
    }
    for (const id of group) {
      for (const { target } of flowLinks(byId.get(id))) {
        if (target !== id && graph.hasNode(target)) graph.setEdge(id, target);
      }
    }
    dagre.layout(graph);
    for (const id of group) {
      const { x, y, height } = graph.node(id);
      positions.set(id, { x: Math.round(gutter + x - nodeWidth / 2), y: Math.round(top + y - height / 2) });
    }
    top += graph.graph().height + groupGap;
  }

  const columns = 5;
  for (const [index, id] of singles.entries()) {
    positions.set(id, {
      x: gutter + (index % columns) * (nodeWidth + 32),
      y: top + Math.floor(index / columns) * (nodeHeight + 28),
    });
  }
  return positions;
}
