import { flowBounds, flowNodeHeight, nodeWidth, waterfallColumnGap } from './flow-geometry.js';
import { connectedGroups, flowLinks, transitionTarget } from './flow-links.js';

const gutter = 28;
const rowGap = 18;
const branchGap = 36;
const groupGap = 56;
const shelfWidth = 1900;
const stride = nodeWidth + waterfallColumnGap;
const terminalStackLimit = 4;
const wrappedStackSize = 3;
const terminalStackOffset = 80;

function takeForest(entries, remaining, outgoing) {
  const node = (block, depth) => ({
    block, depth, height: flowNodeHeight(block), terminal: outgoing.get(block.id).length === 0, children: [],
  });
  const roots = entries.filter(block => remaining.delete(block.id)).map(block => node(block, 0));
  const nodes = [...roots];
  // Breadth-first discovery picks the earliest parent and preserves button order within a branch.
  for (const parent of nodes) {
    parent.children = outgoing.get(parent.block.id).filter(block => remaining.delete(block.id))
      .map((block, index, siblings) => ({
        ...node(block, parent.depth + 1), parent, anchor: siblings.length > 1 ? 1 - index / (siblings.length - 1) : .5,
      }));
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

const stackHeight = children => children.reduce((sum, child) => sum + child.height + rowGap, -rowGap);

function terminalColumns(node) {
  const { children } = node;
  if (node.depth === 0 || children.length <= terminalStackLimit || !children.every(child => child.terminal)) return null;
  const count = Math.ceil(children.length / wrappedStackSize);
  return Array.from({ length: count }, (_, index) => children.slice(
    Math.ceil(index * children.length / count), Math.ceil((index + 1) * children.length / count)));
}

function packTerminalColumns(columns, contours) {
  let top = Infinity, bottom = -Infinity;
  for (const [index, column] of columns.entries()) {
    let y = -stackHeight(column) / 2 + Math.min(index, 2) * terminalStackOffset;
    top = Math.min(top, y);
    for (const child of column) {
      child.step = index + 1;
      child.offset = y + child.height / 2;
      y += child.height + rowGap;
      contours.delete(child);
    }
    bottom = Math.max(bottom, y - rowGap);
  }
  // Reserve the whole fan-out corridor for this parent, even where a stack has fewer cards.
  return columns.map(() => ({ top, bottom }));
}

function packSiblings(siblings, contours, anchor = .5) {
  if (siblings.length === 1) {
    const contour = contours.get(siblings[0]);
    contours.delete(siblings[0]);
    return contour;
  }
  const occupied = [];
  for (const node of siblings) {
    const contour = contours.get(node);
    contours.delete(node);
    // Compare whole branches at each column before assigning the next sibling's vertical offset.
    for (let depth = 0; depth < Math.min(occupied.length, contour.length); depth++) {
      const gap = depth ? branchGap : rowGap;
      node.offset = Math.max(node.offset, occupied[depth].bottom + gap - contour.at(-1 - depth).top);
    }
    for (let depth = 0; depth < contour.length; depth++) {
      const band = contour.at(-1 - depth);
      const top = band.top + node.offset, bottom = band.bottom + node.offset;
      const previous = occupied[depth];
      occupied[depth] = previous
        ? { top: Math.min(previous.top, top), bottom: Math.max(previous.bottom, bottom) }
        : { top, bottom };
    }
  }
  const origin = (siblings.at(-1)?.offset ?? 0) * anchor;
  for (const node of siblings) node.offset -= origin;
  return occupied.reverse().map(({ top, bottom }) => ({ top: top - origin, bottom: bottom - origin }));
}

function compactRootMenu(children, contour) {
  if (children.length < 2) return;
  const center = (children[0].offset + children.at(-1).offset) / 2;
  let top = center - stackHeight(children) / 2;
  for (const child of children) {
    child.cardOffset = top + child.height / 2 - child.offset;
    top += child.height + rowGap;
  }
  const near = contour.at(-1);
  near.top = Math.min(near.top, center - stackHeight(children) / 2);
  near.bottom = Math.max(near.bottom, top - rowGap);
}

function packScenario({ roots, nodes }) {
  const contours = new Map();
  // Store contours from furthest to nearest so a linear branch can reuse its child's array.
  for (let index = nodes.length - 1; index >= 0; index--) {
    const node = nodes[index];
    node.step = 1;
    node.offset = 0;
    const columns = terminalColumns(node);
    const contour = columns ? packTerminalColumns(columns, contours) : packSiblings(node.children, contours, node.anchor);
    if (node.depth === 0) compactRootMenu(node.children, contour);
    contour.push({ top: -node.height / 2, bottom: node.height / 2 });
    contours.set(node, contour);
  }
  packSiblings(roots, contours);
  let top = Infinity, bottom = -Infinity, width = 0;
  const placements = nodes.map(node => {
    node.center = (node.parent?.center ?? 0) + node.offset;
    node.x = node.parent ? node.parent.x + node.step * stride : 0;
    const y = Math.round(node.center + (node.cardOffset ?? 0) - node.height / 2);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + node.height);
    width = Math.max(width, node.x + nodeWidth);
    return { id: node.block.id, x: node.x, y };
  });
  for (const card of placements) card.y -= top;
  return { placements, height: bottom - top, width };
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

function branchesNeedLayout({ roots, nodes }) {
  for (const node of nodes) {
    if (!node.children.length) continue;
    const columns = terminalColumns(node) ?? [node.children];
    for (const [index, column] of columns.entries()) {
      const children = column.map(child => child.block);
      const { left, right } = flowBounds(children);
      const expected = node.block.x + (index + 1) * stride;
      if (left < expected - waterfallColumnGap / 2 || right > expected + nodeWidth + waterfallColumnGap / 2) return true;
      if (children.some((child, row) => row > 0 && child.y < children[row - 1].y)) return true;
    }
  }
  const pending = [...roots].reverse();
  const lastByColumn = new Map();
  while (pending.length) {
    const { block, children } = pending.pop();
    const column = Math.round((block.x - roots[0].block.x) / stride);
    if (block.y < (lastByColumn.get(column) ?? -Infinity)) return true;
    lastByColumn.set(column, block.y);
    for (let index = children.length - 1; index >= 0; index--) pending.push(children[index]);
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
