import { flowBounds, flowNodeHeight, nodeWidth, waterfallColumnGap } from './flow-geometry.js';
import { connectedGroups, flowLinks, transitionTarget } from './flow-links.js';

const gutter = 28;
const rowGap = 18;
const branchGap = 56;
const groupGap = 56;
const shelfWidth = 1900;

function takeForest(entries, remaining, outgoing) {
  const node = (block, depth) => ({ block, depth, height: flowNodeHeight(block), children: [] });
  const roots = entries.filter(block => remaining.delete(block.id)).map(block => node(block, 0));
  const nodes = [...roots];
  // Breadth-first discovery picks the earliest parent and preserves button order within a branch.
  for (const parent of nodes) {
    parent.children = outgoing.get(parent.block.id).filter(block => remaining.delete(block.id))
      .map(block => node(block, parent.depth + 1));
    nodes.push(...parent.children);
  }
  return { roots, nodes };
}

function groupScenarios(blocks) {
  const byId = new Map(blocks.map(block => [block.id, block]));
  const outgoing = new Map(blocks.map(block => [block.id, flowLinks(block)
    .map(button => byId.get(transitionTarget(button))).filter(Boolean)]));
  const remaining = new Set(byId.keys());
  const main = takeForest(blocks.filter(block => block.type === 'start'), remaining, outgoing);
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
    if (roots.length) branches.push(takeForest(roots, remaining, outgoing));
    // A cycle may have no entry block. Use the first remaining block as its entry.
    for (const block of members) {
      if (remaining.has(block.id)) branches.push(takeForest([block], remaining, outgoing));
    }
  }
  return { main, branches, singles };
}

function measureColumn(parents) {
  let minimum = 0;
  const stacks = parents.map(parent => {
    const height = parent.children.reduce((sum, child) => sum + child.height + rowGap, -rowGap);
    const stack = { parent, minimum, height };
    minimum += height + branchGap;
    return stack;
  });
  return { stacks, height: minimum - branchGap };
}

function stackChildren(column, height) {
  // Fit the stacks near their parents while preserving their order and the gaps between them.
  const { stacks } = column;
  const runs = [];
  const average = ({ first, last, total }) => total / (last - first + 1);
  for (const [index, stack] of stacks.entries()) {
    const parentCenter = stack.parent.center ?? height / 2;
    let run = { first: index, last: index, total: parentCenter - stack.height / 2 - stack.minimum };
    while (runs.length && average(runs.at(-1)) > average(run)) {
      const previous = runs.pop();
      run = { first: previous.first, last: index, total: previous.total + run.total };
    }
    runs.push(run);
  }

  for (const run of runs) {
    const offset = Math.max(0, Math.min(height - column.height, average(run)));
    for (let index = run.first; index <= run.last; index++) {
      const { parent, minimum } = stacks[index];
      let top = minimum + offset;
      for (const child of parent.children) {
        child.center = top + child.height / 2;
        top += child.height + rowGap;
      }
    }
  }
}

function packScenario({ roots, nodes }) {
  const parentsByColumn = [[{ children: roots }]];
  for (const node of nodes) {
    if (node.children.length) (parentsByColumn[node.depth + 1] ??= []).push(node);
  }
  const columns = parentsByColumn.map(measureColumn);
  const height = Math.max(...columns.map(column => column.height));
  for (const column of columns) stackChildren(column, height);
  const placements = nodes.map(node => ({ id: node.block.id, x: node.depth * (nodeWidth + waterfallColumnGap),
    y: Math.round(node.center - node.height / 2) }));
  return { placements, height, width: placements.at(-1).x + nodeWidth };
}

function placeScenarios({ main, branches, singles }) {
  const positions = new Map();
  let left = gutter, top = gutter, shelfHeight = 0;
  const place = ({ placements }) => {
    for (const { id, x, y } of placements) positions.set(id, { x: left + x, y: top + y });
  };
  if (main.nodes.length) {
    const packed = packScenario(main);
    place(packed);
    top += packed.height + groupGap;
  }

  for (const branch of branches) {
    const packed = packScenario(branch);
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

function branchesNeedLayout({ nodes }) {
  const columns = [];
  for (const { block, depth } of nodes) {
    const column = columns[depth] ??= { left: block.x, right: block.x + nodeWidth, previousY: -Infinity };
    if (block.y < column.previousY) return true;
    column.left = Math.min(column.left, block.x);
    column.right = Math.max(column.right, block.x + nodeWidth);
    column.previousY = block.y;
  }
  return columns.some(({ left, right }, depth) =>
    right - left > nodeWidth + waterfallColumnGap / 4 || (depth > 0 && columns[depth - 1].right > left));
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
  if ([scenarios.main, ...scenarios.branches].some(branchesNeedLayout) || hasOverlappingBlocks(blocks)) {
    return placeScenarios(scenarios);
  }
  const currentArea = footprint(blocks);
  const cardArea = blocks.reduce((sum, block) => sum + nodeWidth * flowNodeHeight(block), 0);
  if (currentArea < cardArea * 2.6) return null;
  const layout = placeScenarios(scenarios);
  const compact = blocks.map(block => ({ ...block, ...layout.get(block.id) }));
  return footprint(compact) < currentArea * .7 ? layout : null;
}
