import { flowEdgePoints, flowEdgePorts, flowNodeHeight, flowOutputY, nodeHeader, nodeWidth,
  waterfallColumnGap } from './flow-geometry.js';
import { flowLinks, transitionTarget } from './flow-links.js';

let loading;
export function loadFlowRouter() {
  loading ??= import('libavoid-js').then(async ({ AvoidLib }) => {
    await AvoidLib.load();
    return AvoidLib.getInstance();
  });
  return loading;
}

export function flowConnections(positions) {
  const incoming = new Map();
  const links = [];
  for (const from of positions.values()) {
    for (const [index, button] of flowLinks(from).entries()) {
      const to = positions.get(transitionTarget(button));
      if (!to) continue;
      const link = { from, to, button, index };
      if (!incoming.has(to.id)) incoming.set(to.id, []);
      incoming.get(to.id).push(link);
      links.push(link);
    }
  }
  for (const group of incoming.values()) {
    const height = flowNodeHeight(group[0].to);
    const intervals = group.length - 1;
    const gap = intervals ? Math.min(8, (height - 16) / intervals) : 0;
    const first = Math.max(8, 1 + nodeHeader / 2 - intervals * gap / 2);
    group.forEach((link, index) => { link.inputY = first + gap * index; });
  }
  return { links, incoming };
}

function waterfallPaths(positions, ports, orthogonal) {
  const channels = new Map();
  const cards = [...positions.values()].map(card => ({
    left: card.x, right: card.x + nodeWidth, top: card.y, bottom: card.y + flowNodeHeight(card),
  }));
  for (const [index, [start, end]] of ports.entries()) {
    if (end.x - start.x !== waterfallColumnGap) continue;
    const top = Math.min(start.y, end.y), bottom = Math.max(start.y, end.y);
    if (!channels.has(start.x)) channels.set(start.x, []);
    channels.get(start.x).push({ index, start, end, top, bottom });
  }

  const paths = Array(ports.length).fill(null);
  const occupied = [];
  for (const [left, channel] of [...channels.entries()].sort(([a], [b]) => a - b)) {
    channel.sort((a, b) => a.start.y - b.start.y);
    // Curves with identical x controls preserve vertical order if both sets of ports do.
    if (channel.some(({ start, end }, i) => i > 0
      && (start.y <= channel[i - 1].start.y || end.y <= channel[i - 1].end.y))) continue;
    const right = left + waterfallColumnGap;
    const top = Math.min(...channel.map(route => route.top));
    const bottom = Math.max(...channel.map(route => route.bottom));
    if (occupied.some(box => left < box.right && top <= box.bottom && bottom >= box.top)) continue;
    if (cards.some(card => card.left < right && card.right > left && card.top <= bottom && card.bottom >= top)) continue;
    if (orthogonal) {
      const curved = new Set(channel.map(route => route.index));
      const crossesChannel = orthogonal.some((route, index) => !curved.has(index) && route.some((b, i) => {
        if (i === 0) return false;
        const a = route[i - 1];
        return Math.min(a.x, b.x) < right && Math.max(a.x, b.x) > left
          && Math.min(a.y, b.y) <= bottom && Math.max(a.y, b.y) >= top;
      }));
      if (crossesChannel) continue;
    }
    occupied.push({ right, top, bottom });
    const middle = (left + right) / 2;
    for (const { index, start, end } of channel) {
      paths[index] = `M ${start.x} ${start.y} C ${middle} ${start.y}, ${middle} ${end.y}, ${end.x} ${end.y}`;
    }
  }
  return paths;
}

export async function layoutFlowLinks(positions, links) {
  const ports = links.map(({ from, to, index, inputY }) => flowEdgePorts(from, to, index, inputY));
  const paths = waterfallPaths(positions, ports);
  if (paths.every(Boolean)) return { routes: ports, paths };
  const routes = routeFlowLinks(await loadFlowRouter(), positions, links);
  const curves = waterfallPaths(positions, ports, routes);
  const pathsWithCrossings = flowPaths(routes.map((route, index) => curves[index] ? [] : route));
  return { routes: routes.map((route, index) => curves[index] ? ports[index] : route),
    paths: pathsWithCrossings.map((path, index) => curves[index] ?? path) };
}

export function routeFlowLinks(Avoid, positions, links) {
  if (!links.length) return [];
  const fallback = link => flowEdgePoints(link.from, link.to, link.index, link.inputY);
  if (!Avoid) return links.map(fallback);

  const router = new Avoid.Router(Avoid.RouterFlag.OrthogonalRouting);
  try {
    const { RoutingParameter, RoutingOption, ConnDirFlag } = Avoid;
    router.setRoutingParameter(RoutingParameter.shapeBufferDistance, 2);
    router.setRoutingParameter(RoutingParameter.idealNudgingDistance, 4);
    router.setRoutingParameter(RoutingParameter.fixedSharedPathPenalty, 100);
    router.setRoutingOption(RoutingOption.nudgeOrthogonalSegmentsConnectedToShapes, false);
    router.setRoutingOption(RoutingOption.penaliseOrthogonalSharedPathsAtConnEnds, true);
    const shapes = new Map(Array.from(positions.values(), block => [block.id, router.addShape({
      x: block.x, y: block.y, width: nodeWidth, height: flowNodeHeight(block),
    })]));
    function end(block, pin, x, y, directions) {
      const shape = shapes.get(block.id);
      shape.addPin({ classId: pin, x, y, directions, proportional: false });
      return { shape, pin };
    }
    const connectors = links.map(({ from, to, index, inputY }, edgeIndex) => {
      const pin = edgeIndex * 2 + 1;
      return router.addConnector(
        end(from, pin, nodeWidth, flowOutputY(from, index), ConnDirFlag.ConnDirRight),
        end(to, pin + 1, 0, inputY, ConnDirFlag.ConnDirLeft),
      );
    });
    router.processTransaction();
    const routes = connectors.map((connector, index) => connector.hasValidRoute() ? connector.displayRoute() : fallback(links[index]));
    return separateTracks(routes, positions);
  } finally {
    router.delete();
  }
}

const trackGap = 3;

function segment(start, end) {
  const axis = start.y === end.y ? 'x' : 'y';
  const perpendicular = axis === 'x' ? 'y' : 'x';
  return { axis, perpendicular, track: start[perpendicular], min: Math.min(start[axis], end[axis]), max: Math.max(start[axis], end[axis]) };
}

function overlaps(a, b, gap) {
  return a.axis === b.axis && Math.abs(a.track - b.track) < gap
    && Math.min(a.max, b.max) - Math.max(a.min, b.min) > .01;
}

function cutsCard(line, card) {
  const horizontal = line.axis === 'x';
  const near = horizontal ? card.top : card.left;
  const far = horizontal ? card.bottom : card.right;
  const start = horizontal ? card.left : card.top;
  const end = horizontal ? card.right : card.bottom;
  return line.track > near - 1 && line.track < far + 1 && line.min < end - .01 && line.max > start + .01;
}

// Keep each port fixed and move a shared straight section together with its two bends.
function separateTracks(routes, positions) {
  const cards = Array.from(positions.values(), block => ({
    left: block.x, right: block.x + nodeWidth, top: block.y, bottom: block.y + flowNodeHeight(block),
  }));
  const reserved = [];
  return routes.map(route => {
    const points = route.map(({ x, y }) => ({ x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 }));
    const lines = points.slice(1).map((end, index) => segment(points[index], end));
    for (const gap of [trackGap, trackGap / 2]) {
      const conflicts = line => reserved.some(other => overlaps(line, other, gap));
      for (let index = 1; index < lines.length - 1; index++) {
        if (!conflicts(lines[index])) continue;
        const { perpendicular, track } = lines[index];
        const [start, end] = [points[index], points[index + 1]];
        for (let step = 1; step <= 12; step++) {
          const lane = track + Math.ceil(step / 2) * gap * (step % 2 ? 1 : -1);
          const entry = { ...start, [perpendicular]: lane };
          const exit = { ...end, [perpendicular]: lane };
          const moved = [segment(points[index - 1], entry), segment(entry, exit), segment(exit, points[index + 2])];
          if (moved.some((line, i) => {
            const previous = lines[index + i - 1];
            return line.max - line.min < .5 || cards.some(card => cutsCard(line, card) && !cutsCard(previous, card))
              || conflicts(line) && (i === 1 || !conflicts(previous));
          })) continue;
          points[index] = entry;
          points[index + 1] = exit;
          lines.splice(index - 1, 3, ...moved);
          break;
        }
      }
    }
    reserved.push(...lines);
    return points;
  });
}

export function flowPaths(routes, { crossings = true } = {}) {
  const verticals = crossings ? routes.flatMap((route, index) => route.slice(1).flatMap((end, i) => {
    const start = route[i];
    if (start.x !== end.x || start.y === end.y) return [];
    return [{ index, x: start.x, top: Math.min(start.y, end.y), bottom: Math.max(start.y, end.y) }];
  })) : [];
  return routes.map((route, index) => {
    if (!route.length) return '';
    const [first, ...points] = route;
    return points.reduce((path, end, i) => {
      const start = route[i];
      if (start.x === end.x) return path + ' V ' + end.y;
      if (start.y !== end.y) return path + ' L ' + end.x + ' ' + end.y;
      const direction = Math.sign(end.x - start.x);
      const gaps = verticals
        .filter(line => line.index !== index && line.top < start.y && start.y < line.bottom)
        .map(line => (line.x - start.x) * direction)
        .filter(distance => distance > 6 && distance < Math.abs(end.x - start.x) - 6)
        .sort((a, b) => a - b);
      let resume = 0;
      for (const gap of gaps) {
        const left = gap - 3, right = gap + 3;
        if (left > resume) path += ' H ' + (start.x + left * direction);
        if (right > resume) path += ' M ' + (start.x + right * direction) + ' ' + start.y;
        resume = right;
      }
      return path + ' H ' + end.x;
    }, 'M ' + first.x + ' ' + first.y);
  });
}
