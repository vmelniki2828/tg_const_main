import { flowBounds, flowNodeHeight, nodeWidth } from './flow-geometry.js';
import { connectedGroups, flowLinks, transitionTarget } from './flow-links.js';

const gutter = 28;
const rowGap = 20;
const columnGap = 52;
const stepGap = 92;
const groupGap = 56;
const preferredStackHeight = 800;
const stackOffset = 100;
const minimumShelfWidth = 1900;

function takeSteps(entries, remaining, outgoing) {
  const steps = [];
  let step = entries.filter(block => remaining.delete(block.id));
  while (step.length) {
    steps.push(step);
    // Visit each block at its shortest distance, in the order of the parent's buttons.
    step = step.flatMap(block => outgoing.get(block.id).filter(next => remaining.delete(next.id)));
  }
  return steps;
}

function groupScenarios(blocks) {
  const byId = new Map(blocks.map(block => [block.id, block]));
  const outgoing = new Map(blocks.map(block => [block.id, flowLinks(block)
    .map(button => byId.get(transitionTarget(button))).filter(Boolean)]));
  const remaining = new Set(byId.keys());
  const main = takeSteps(blocks.filter(block => block.type === 'start'), remaining, outgoing);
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
    if (roots.length) branches.push(takeSteps(roots, remaining, outgoing));
    // A cycle may have no entry block. Use the first remaining block as its entry.
    for (const block of members) {
      if (remaining.has(block.id)) branches.push(takeSteps([block], remaining, outgoing));
    }
  }
  return { main, branches, singles };
}

function stackStep(blocks) {
  const stacks = [];
  let stack;
  for (const block of blocks) {
    const height = flowNodeHeight(block);
    if (!stack || stack.height + rowGap + height > preferredStackHeight) {
      stack = { placements: [], height: 0 };
      stacks.push(stack);
    }
    const y = stack.height ? stack.height + rowGap : 0;
    stack.placements.push({ id: block.id, y });
    stack.height = y + height;
  }
  return stacks;
}

function stackTop(column) {
  return Math.min(column, 3) * stackOffset;
}

function packStep(blocks, nextStep) {
  const stacks = stackStep(blocks);
  if (stacks.length === 1 || !nextStep) return stacks;

  const nextIds = new Set(nextStep.map(block => block.id));
  const terminal = [], continuing = [];
  for (const block of blocks) {
    const leadsForward = flowLinks(block).some(button => nextIds.has(transitionTarget(button)));
    (leadsForward ? continuing : terminal).push(block);
  }
  // Keep forward links close to the next step when the current one spans multiple columns.
  return [...stackStep(terminal), ...stackStep(continuing)];
}

function packScenario(scenario) {
  const steps = scenario.map((blocks, index) => packStep(blocks, scenario[index + 1]));
  const height = Math.max(...steps.map(step => Math.max(...step.map(stack => stack.height)) + stackTop(step.length - 1)));
  const placements = [];
  let width = 0;
  for (const [index, step] of steps.entries()) {
    if (index) width += step.length > 1 || steps[index - 1].length > 1 ? stepGap : columnGap;
    const stackHeight = height - stackTop(step.length - 1);
    for (const [column, stack] of step.entries()) {
      if (column) width += columnGap;
      const top = Math.round((stackHeight - stack.height) / 2) + stackTop(column);
      for (const { id, y } of stack.placements) placements.push({ id, x: width, y: top + y });
      width += nodeWidth;
    }
  }
  return { placements, height, width };
}

function placeScenarios({ main, branches, singles }) {
  const positions = new Map();
  let left = gutter, top = gutter, shelfHeight = 0;
  let shelfWidth = minimumShelfWidth;
  const place = ({ placements }) => {
    for (const { id, x, y } of placements) positions.set(id, { x: left + x, y: top + y });
  };
  if (main.length) {
    const packed = packScenario(main);
    place(packed);
    shelfWidth = Math.max(shelfWidth, packed.width);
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

function stepsNeedLayout(steps) {
  let minimumLeft = -Infinity;
  for (const step of steps) {
    const { left, right, top, bottom } = flowBounds(step);
    if (left < minimumLeft) return true;
    minimumLeft = right;
    const singleStack = right - left <= nodeWidth + columnGap / 2;
    if (singleStack && bottom - top > preferredStackHeight) {
      const tallest = Math.max(...step.map(flowNodeHeight));
      if (bottom - top > Math.max(preferredStackHeight, tallest) * 1.15) return true;
    }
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
  if ([scenarios.main, ...scenarios.branches].some(stepsNeedLayout) || hasOverlappingBlocks(blocks)) {
    return placeScenarios(scenarios);
  }
  const currentArea = footprint(blocks);
  const cardArea = blocks.reduce((sum, block) => sum + nodeWidth * flowNodeHeight(block), 0);
  if (currentArea < cardArea * 2.6) return null;
  const layout = placeScenarios(scenarios);
  const compact = blocks.map(block => ({ ...block, ...layout.get(block.id) }));
  return footprint(compact) < currentArea * .7 ? layout : null;
}
