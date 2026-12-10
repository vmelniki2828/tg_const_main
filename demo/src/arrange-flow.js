import { flowBounds, flowNodeHeight, nodeWidth } from './flow-geometry.js';
import { connectedGroups, flowLinks, transitionTarget } from './flow-links.js';

const gutter = 28;
const rowGap = 12;
const columnGap = 52;
const groupGap = 40;
const shelfWidth = 1900;

function takeColumns(entries, remaining, outgoing) {
  const columns = [];
  let column = entries.filter(block => remaining.delete(block.id));
  while (column.length) {
    columns.push(column);
    // Visit each block at its shortest distance, in the order of the parent's buttons.
    column = column.flatMap(block => outgoing.get(block.id).filter(next => remaining.delete(next.id)));
  }
  return columns;
}

function groupScenarios(blocks) {
  const byId = new Map(blocks.map(block => [block.id, block]));
  const outgoing = new Map(blocks.map(block => [block.id, flowLinks(block)
    .map(button => byId.get(transitionTarget(button))).filter(Boolean)]));
  const remaining = new Set(byId.keys());
  const main = takeColumns(blocks.filter(block => block.type === 'start'), remaining, outgoing);
  const branches = [];
  const singles = [];

  for (const group of connectedGroups(blocks.filter(block => remaining.has(block.id)))) {
    if (group.length === 1) {
      singles.push(byId.get(group[0]));
      continue;
    }
    const members = group.map(id => byId.get(id));
    const incoming = new Set(members.flatMap(block => outgoing.get(block.id))
      .filter(block => remaining.has(block.id)).map(block => block.id));
    const roots = members.filter(block => !incoming.has(block.id));
    if (roots.length) branches.push(takeColumns(roots, remaining, outgoing));
    // A cycle may have no entry block. Use the first remaining block as its entry.
    for (const block of members) {
      if (remaining.has(block.id)) branches.push(takeColumns([block], remaining, outgoing));
    }
  }
  return { main, branches, singles };
}

function packColumns(columns) {
  const stacks = columns.map(column => {
    let bottom = -rowGap;
    const placements = column.map(block => {
      const y = bottom + rowGap;
      bottom = y + flowNodeHeight(block);
      return { id: block.id, y };
    });
    return { placements, height: bottom };
  });
  const height = Math.max(...stacks.map(stack => stack.height));
  const placements = stacks.flatMap((stack, index) => stack.placements.map(({ id, y }) => ({
    id, x: index * (nodeWidth + columnGap), y: y + Math.round((height - stack.height) / 2),
  })));
  return { placements, height, width: stacks.length * (nodeWidth + columnGap) - columnGap };
}

function placeScenarios({ main, branches, singles }) {
  const positions = new Map();
  let left = gutter, top = gutter, shelfHeight = 0;
  const place = ({ placements }) => {
    for (const { id, x, y } of placements) positions.set(id, { x: left + x, y: top + y });
  };
  if (main.length) {
    const packed = packColumns(main);
    place(packed);
    top += packed.height + groupGap;
  }

  for (const branch of branches) {
    const packed = packColumns(branch);
    if (left !== gutter && left + packed.width > gutter + shelfWidth) {
      top += shelfHeight + groupGap;
      left = gutter;
      shelfHeight = 0;
    }
    place(packed);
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

export function arrangeBlocks(blocks) {
  return placeScenarios(groupScenarios(blocks));
}

function columnsOutOfOrder(columns) {
  let minimumLeft = -Infinity;
  for (const column of columns) {
    const xs = column.map(block => block.x);
    const left = Math.min(...xs), right = Math.max(...xs);
    if (left < minimumLeft || right - left > columnGap / 2) return true;
    minimumLeft = right + nodeWidth;
  }
  return false;
}

function hasOverlappingBlocks(blocks) {
  const ordered = [...blocks].sort((a, b) => a.y - b.y);
  return ordered.some((block, index) => {
    const bottom = block.y + flowNodeHeight(block);
    for (let next = index + 1; next < ordered.length && ordered[next].y < bottom; next++) {
      if (Math.abs(ordered[next].x - block.x) < nodeWidth) return true;
    }
    return false;
  });
}

function footprint(blocks) {
  const { left, top, right, bottom } = flowBounds(blocks);
  return (right - left) * (bottom - top);
}

export function suggestCompactLayout(blocks) {
  if (blocks.length < 2) return null;
  const scenarios = groupScenarios(blocks);
  if ([scenarios.main, ...scenarios.branches].some(columnsOutOfOrder) || hasOverlappingBlocks(blocks)) {
    return placeScenarios(scenarios);
  }
  const currentArea = footprint(blocks);
  const cardArea = blocks.reduce((sum, block) => sum + nodeWidth * flowNodeHeight(block), 0);
  if (currentArea < cardArea * 2.6) return null;
  const layout = placeScenarios(scenarios);
  const compact = blocks.map(block => ({ ...block, ...layout.get(block.id) }));
  return footprint(compact) < currentArea * .7 ? layout : null;
}
