import dagre from '@dagrejs/dagre';
import { flowBounds, flowNodeHeight, nodeWidth } from './flow-geometry.js';
import { connectedGroups, flowLinks } from './flow-links.js';

const gutter = 28;
const rowGap = 12;
const columnGap = 52;
const groupGap = 40;
const maxColumnHeight = 840;
const shelfWidth = 1900;

function orderRanks(blocks) {
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({ rankdir: 'LR', ranksep: columnGap, nodesep: rowGap });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const block of blocks) graph.setNode(block.id, { width: nodeWidth, height: flowNodeHeight(block) });
  for (const block of blocks) {
    for (const { target } of flowLinks(block)) {
      if (target !== block.id && graph.hasNode(target)) graph.setEdge(block.id, target);
    }
  }
  dagre.layout(graph);
  const ranks = new Map();
  for (const block of blocks) {
    const node = graph.node(block.id);
    if (!ranks.has(node.x)) ranks.set(node.x, []);
    ranks.get(node.x).push({ id: block.id, order: node.y, height: node.height });
  }
  return [...ranks.entries()].sort(([left], [right]) => left - right)
    .map(([, rank]) => rank.sort((a, b) => a.order - b.order));
}

function packGroup(blocks) {
  const columns = [];
  for (const rank of orderRanks(blocks)) {
    let column = { placements: [], height: 0 };
    columns.push(column);
    for (const node of rank) {
      if (column.height && column.height + rowGap + node.height > maxColumnHeight) {
        column = { placements: [], height: 0 };
        columns.push(column);
      }
      const y = column.height ? column.height + rowGap : 0;
      column.placements.push({ id: node.id, y });
      column.height = y + node.height;
    }
  }
  const height = Math.max(...columns.map(column => column.height));
  const placements = columns.flatMap((column, index) => column.placements.map(({ id, y }) => ({
    id, x: index * (nodeWidth + columnGap), y: Math.round(y + (height - column.height) / 2),
  })));
  return { placements, height, width: columns.length * (nodeWidth + columnGap) - columnGap };
}

export function arrangeBlocks(blocks) {
  const byId = new Map(blocks.map(block => [block.id, block]));
  const positions = new Map();
  const singles = [];
  let left = gutter, top = gutter, shelfHeight = 0;

  for (const group of connectedGroups(blocks)) {
    const root = byId.get(group[0]);
    if (group.length === 1 && root.type !== 'start') {
      singles.push(root);
      continue;
    }
    const packed = packGroup(group.map(id => byId.get(id)));
    if (left !== gutter && left + packed.width > gutter + shelfWidth) {
      top += shelfHeight + groupGap;
      left = gutter;
      shelfHeight = 0;
    }
    for (const { id, x, y } of packed.placements) positions.set(id, { x: left + x, y: top + y });
    left += packed.width + groupGap;
    shelfHeight = Math.max(shelfHeight, packed.height);
  }

  if (shelfHeight) top += shelfHeight + groupGap;
  const columns = Math.floor((shelfWidth + rowGap) / (nodeWidth + rowGap));
  for (let index = 0; index < singles.length; index += columns) {
    const row = singles.slice(index, index + columns);
    row.forEach((block, column) => positions.set(block.id, { x: gutter + column * (nodeWidth + rowGap), y: top }));
    top += Math.max(...row.map(flowNodeHeight)) + rowGap;
  }
  return positions;
}

function footprint(blocks) {
  const { left, top, right, bottom } = flowBounds(blocks);
  return (right - left) * (bottom - top);
}

export function suggestCompactLayout(blocks) {
  if (blocks.length < 2) return null;
  const currentArea = footprint(blocks);
  const cardArea = blocks.reduce((sum, block) => sum + nodeWidth * flowNodeHeight(block), 0);
  if (currentArea < cardArea * 2.6) return null;
  const layout = arrangeBlocks(blocks);
  const compact = blocks.map(block => ({ ...block, ...layout.get(block.id) }));
  return footprint(compact) < currentArea * .7 ? layout : null;
}
