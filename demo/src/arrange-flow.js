import dagre from '@dagrejs/dagre';
import { flowNodeHeight, nodeWidth } from './flow-geometry.js';
import { connectedGroups, flowLinks } from './flow-links.js';

const gutter = 30;
const groupGap = 48;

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
    graph.setGraph({ rankdir: 'LR', ranksep: 72, nodesep: 16 });
    graph.setDefaultEdgeLabel(() => ({}));
    for (const id of group) {
      graph.setNode(id, { width: nodeWidth, height: flowNodeHeight(byId.get(id)) });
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
  for (let index = 0; index < singles.length; index += columns) {
    const row = singles.slice(index, index + columns);
    row.forEach((id, column) => positions.set(id, { x: gutter + column * (nodeWidth + 20), y: top }));
    top += Math.max(...row.map(id => flowNodeHeight(byId.get(id)))) + 16;
  }
  return positions;
}
