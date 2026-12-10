import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveAsset } from '../server/projection/values.js';
import { restoreFlowThumbnails } from '../server/restore-flow-thumbnails.js';
import { decodeAttachmentName } from '../src/attachment-name.js';
import { arrangeBlocks, suggestCompactLayout } from '../src/arrange-flow.js';
import { canvasGesture, expandFlowFrame, flowBounds, flowEdgePoints, flowNodeHeight, moveNode, nodeWidth, waterfallColumnGap,
  zoomAround } from '../src/flow-geometry.js';
import { connectedGroups } from '../src/flow-links.js';
import { flowConnections, flowPaths, layoutFlowLinks, loadFlowRouter, routeFlowLinks } from '../src/flow-routing.js';

test('canvas navigation takes priority over block dragging for Ctrl, right click and the hand tool', () => {
  const handle = { button: 0, onNode: true, onHandle: true, pointerType: 'mouse' };
  assert.equal(canvasGesture(handle, false), 'move');
  assert.equal(canvasGesture(handle, true), 'pan');
  assert.equal(canvasGesture({ ...handle, ctrlKey: true }, false), 'pan');
  assert.equal(canvasGesture({ ...handle, button: 2 }, false), 'pan');
  assert.equal(canvasGesture({ ...handle, onHandle: false }, false), null);
  assert.equal(canvasGesture({ ...handle, onHandle: false, onNode: false }, false), 'pan');
  assert.equal(canvasGesture({ ...handle, onHandle: false, onNode: false, pointerType: 'touch' }, false), null);
});

test('wheel zoom preserves the world point under the pointer even in negative coordinates', () => {
  const cursor = { x: 300, y: 150 };
  const view = { left: 200, top: 50, zoom: 1 };
  assert.deepEqual(zoomAround(view, 1.5, cursor), { left: 450, top: 150, zoom: 1.5 });
  assert.deepEqual(zoomAround(view, 0, cursor), { left: -275, top: -140, zoom: .05 });
  assert.deepEqual(moveNode({ x: 50, y: 50 }, -80, -70), { x: -30, y: -20 });
});

test('viewport keeps room to pan above the first blocks and keeps room after edits', () => {
  const size = { width: 1000, height: 700 };
  const bounds = { left: 20, top: 20, right: 800, bottom: 800 };
  let area = expandFlowFrame(null, bounds, { zoom: 1, left: 0, top: 0 }, size);
  for (const top of [-600, -1200, -2000, -3200]) {
    const before = area;
    area = expandFlowFrame(before, bounds, { zoom: 1, left: 0, top }, size);
    assert.ok(area.top < top);
    assert.ok(area.top <= before.top && area.bottom >= before.bottom);
    assert.deepEqual(expandFlowFrame(area, { ...bounds, bottom: 200 }, { zoom: 1, left: 0, top }, size), area);
  }
});

test('archive attachments restore Latin-1 and Windows-1252 filename corruption without changing valid text', () => {
  const cyrillic = 'Привіт, Україно! 🇺🇦 #1.png';
  const broken = Buffer.from(cyrillic).toString('latin1');
  assert.equal(decodeAttachmentName(broken), cyrillic);
  assert.equal(archiveAsset({ originalname: broken }).name, cyrillic);
  assert.equal(decodeAttachmentName('ÐŸÑ€Ð¸Ð²Ñ–Ñ‚.png'), 'Привіт.png');
  assert.equal(decodeAttachmentName(cyrillic), cyrillic);
  assert.equal(decodeAttachmentName('Ñandú.png'), 'Ñandú.png');
  assert.equal(archiveAsset({ path: '/files/logo.png?preview=1' }).name, 'logo.png');
});

test('layout groups real branches, preserves links and keeps disconnected blocks accessible', () => {
  const block = (id, targets = [], type = 'message') => ({
    id, type, title: id, x: 8000, y: 6000,
    buttons: targets.map(target => ({ id: target, target })),
  });
  const blocks = [
    block('a', ['quiz', 'url'], 'start'),
    { ...block('quiz', ['a', 'missing'], 'quiz'), successTarget: 'result' },
    block('result'),
    block('side-a', ['side-b']),
    block('side-b'),
    block('single'),
    block('single-two'),
  ];
  const original = structuredClone(blocks);
  assert.deepEqual(connectedGroups(blocks), [['a', 'quiz', 'result'], ['side-a', 'side-b'], ['single'], ['single-two']]);
  const positions = arrangeBlocks(blocks);
  assert.deepEqual(blocks, original);
  assert.deepEqual(arrangeBlocks(blocks), positions);
  assert.equal(positions.size, blocks.length);
  const firstBranch = flowBounds(blocks.slice(0, 3).map(block => ({ ...block, ...positions.get(block.id) })));
  assert.ok(positions.get('side-a').y > firstBranch.bottom || positions.get('side-a').x > firstBranch.right);
  assert.equal(positions.get('single').y, positions.get('single-two').y);
  assert.ok(positions.get('side-b').x >= positions.get('side-a').x + nodeWidth);
  for (const [id, point] of positions) {
    for (const [otherId, other] of positions) {
      const upper = point.y <= other.y ? id : otherId;
      const height = flowNodeHeight(blocks.find(block => block.id === upper));
      assert.ok(id === otherId || Math.abs(point.x - other.x) >= nodeWidth || Math.abs(point.y - other.y) >= height);
    }
  }
});

test('each menu becomes a waterfall of its own children in button order', () => {
  const menu = (id, targets, index) => ({
    id, x: 28 + index * 320, y: 28, buttons: targets.map(target => ({ target })),
    assets: index % 2 ? [{ name: 'photo.jpg' }] : [],
  });
  const blocks = [
    { ...menu('start', ['promos', 'bonuses', 'hall', 'quiz'], 0), type: 'start' },
    menu('bonuses', ['daily', 'weekly', 'monthly', 'personal'], 2),
    menu('promos', ['events'], 1),
    menu('hall', [], 3),
    menu('quiz', [], 4),
    menu('weekly', ['stage-one', 'stage-two'], 5),
    menu('events', ['event-details'], 6),
    menu('daily', [], 7),
    menu('monthly', [], 8),
    menu('personal', [], 9),
    menu('event-details', [], 10),
    menu('stage-one', [], 11),
    menu('stage-two', [], 12),
  ];
  const positions = suggestCompactLayout(blocks);
  assert.ok(positions);
  const compact = blocks.map(block => ({ ...block, ...positions.get(block.id) }));
  const byId = new Map(compact.map(block => [block.id, block]));
  const stride = byId.get('promos').x - byId.get('start').x;
  assert.ok(stride > nodeWidth);
  for (const parent of compact.filter(block => block.buttons.length)) {
    const children = parent.buttons.map(button => byId.get(button.target));
    for (const [index, child] of children.entries()) {
      assert.equal(child.x, parent.x + stride);
      if (index) {
        const gap = child.y - children[index - 1].y - flowNodeHeight(children[index - 1]);
        assert.ok(gap > 0 && gap < 30);
      }
    }
  }
  const root = byId.get('start');
  const menuBounds = flowBounds(root.buttons.map(button => byId.get(button.target)));
  assert.ok(Math.abs(root.y + flowNodeHeight(root) / 2 - (menuBounds.top + menuBounds.bottom) / 2) <= 1);
  assert.ok(byId.get('daily').y > byId.get('events').y + flowNodeHeight(byId.get('events')));
  assert.ok(byId.get('stage-one').y > byId.get('event-details').y + flowNodeHeight(byId.get('event-details')));
  assert.equal(suggestCompactLayout(compact), null);
  assert.equal(blocks[1].x, 668);
});

test('layout uses the shortest path from start even with shortcuts, return links and cycles', () => {
  const block = (id, targets, type = 'message') => ({
    id, type, buttons: targets.map(target => ({ id: target, target })),
  });
  const blocks = [
    block('late', ['early', 'start']),
    block('external', ['early', 'detour']),
    block('early', ['middle']),
    block('middle', ['late']),
    block('detour', ['external']),
    block('start', ['early', 'shortcut'], 'start'),
    block('shortcut', ['early']),
    { ...block('website', []), buttons: [{ id: 'link', target: 'start', action: 'url', url: 'https://example.com' }] },
  ];
  const positions = arrangeBlocks(blocks);
  const x = id => positions.get(id).x;
  const y = id => positions.get(id).y;
  const stride = x('early') - x('start');
  assert.ok(stride > nodeWidth);
  assert.equal(x('shortcut'), x('early'));
  assert.ok(y('early') < y('shortcut'));
  assert.equal(x('middle'), x('start') + stride * 2);
  assert.equal(x('late'), x('start') + stride * 3);
  assert.equal(x('external'), x('start'));
  assert.equal(x('detour'), x('early'));
  const positioned = blocks.map(item => ({ ...item, ...positions.get(item.id) }));
  const main = flowBounds(positioned.filter(item => ['start', 'early', 'middle', 'late', 'shortcut'].includes(item.id)));
  assert.ok(y('external') > main.bottom);
  assert.ok(y('website') > main.bottom);
  const { links } = flowConnections(new Map(positioned.map(item => [item.id, item])));
  assert.ok(links.some(link => link.from.id === 'late' && link.to.id === 'start'));
  assert.ok(links.every(link => link.from.id !== 'website'));
});

test('misordered or overlapping cards get a layout preview even when the saved layout is compact', () => {
  const start = { id: 'start', type: 'start', x: 28, y: 28, buttons: [{ target: 'first' }] };
  const first = { id: 'first', x: 580, y: 28, buttons: [{ target: 'second' }] };
  const second = { id: 'second', x: 304, y: 28 };
  const misordered = suggestCompactLayout([start, first, second]);
  assert.ok(misordered.get('first').x < misordered.get('second').x);
  const overlaps = suggestCompactLayout([start, { ...first, x: 304 }, { id: 'single', x: 310, y: 30 }]);
  assert.ok(overlaps.get('single').y > overlaps.get('first').y + flowNodeHeight(first));
});

test('crowded ending menus widen inside their own branch without interleaving other menus', () => {
  const node = (id, ids, type = 'message') => ({ id, type, buttons: ids.map(target => ({ target })) });
  const leaves = (prefix, count) => Array.from({ length: count }, (_, index) => node(prefix + index, []));
  const first = leaves('a', 7), second = leaves('b', 5);
  const blocks = [node('start', ['first', 'second'], 'start'),
    node('first', first.map(block => block.id)), node('second', second.map(block => block.id)), ...first, ...second];
  const layout = arrangeBlocks(blocks);
  const positioned = list => list.map(block => ({ ...block, ...layout.get(block.id) }));
  const firstStack = flowBounds(positioned(first)), secondStack = flowBounds(positioned(second));
  const [a, b] = positioned(blocks.slice(1, 3));
  assert.equal(a.x, b.x);
  assert.equal(firstStack.left, a.x + nodeWidth + waterfallColumnGap);
  assert.equal(secondStack.left, b.x + nodeWidth + waterfallColumnGap);
  assert.ok(firstStack.right > firstStack.left + nodeWidth);
  assert.ok(secondStack.right > secondStack.left + nodeWidth);
  assert.ok(firstStack.bottom < secondStack.top);
  const compact = positioned(blocks);
  assert.equal(suggestCompactLayout(compact), null);
  const mixed = compact.map(block => block.id === second[0].id
    ? { ...block, y: firstStack.top - flowNodeHeight(block) - 30 } : block);
  assert.ok(suggestCompactLayout(mixed));
});

test('ordered links in a clear column gap curve between their ports', async () => {
  const start = { id: 'start', x: 28, y: 100, buttons: [{ target: 'first' }, { target: 'second' }] };
  const x = start.x + nodeWidth + waterfallColumnGap;
  const first = { id: 'first', x, y: 30 };
  const second = { id: 'second', x, y: 280 };
  const positions = new Map([start, first, second].map(block => [block.id, block]));
  const layout = () => layoutFlowLinks(positions, flowConnections(positions).links);
  const { routes, paths } = await layout();
  assert.ok(paths.every(path => path.includes(' C ')));
  assert.deepEqual(routes[0], [{ x: start.x + nodeWidth, y: 197.5 }, { x, y: 46 }]);

  positions.set('first', { ...first, y: 400 });
  assert.ok((await layout()).paths.every(path => !path.includes(' C ')));
  positions.set('first', first);
  positions.set('obstacle', { id: 'obstacle', x: start.x + nodeWidth + 10, y: 74 });
  assert.ok((await layout()).paths.every(path => !path.includes(' C ')));
});

test('connections keep their ports and route separately around intervening cards', async () => {
  const from = { id: 'source', x: 30, y: 30, assets: [{ name: 'preview' }], buttons: [
    { id: 'a', target: 'target' }, { id: 'b', target: 'target' },
  ] };
  const to = { id: 'target', x: 590, y: 55 };
  const obstacle = { id: 'obstacle', x: 315, y: 125, buttons: Array.from({ length: 4 }, () => ({})) };
  const positions = new Map([from, obstacle, to].map(block => [block.id, block]));
  const Avoid = await loadFlowRouter();

  function checkRoutes(target) {
    positions.set(to.id, target);
    const { links } = flowConnections(positions);
    const [first, second] = routeFlowLinks(Avoid, positions, links);
    assert.deepEqual(first[0], { x: 254, y: 175.5 });
    assert.deepEqual(second[0], { x: 254, y: 196.5 });
    assert.deepEqual(first.at(-1), { x: target.x, y: target.y + 12 });
    assert.deepEqual(second.at(-1), { x: target.x, y: target.y + 20 });
    const segments = points => points.slice(1).map((end, i) => [points[i], end]);
    for (const [start, end] of [...segments(first), ...segments(second)]) {
      if (start.y !== end.y) continue;
      const crossesObstacle = start.y > obstacle.y && start.y < obstacle.y + flowNodeHeight(obstacle)
        && Math.min(start.x, end.x) < obstacle.x + nodeWidth && Math.max(start.x, end.x) > obstacle.x;
      assert.equal(crossesObstacle, false);
    }
    for (const [a, b] of segments(first)) {
      for (const [c, d] of segments(second)) {
        const axis = a.x === b.x ? 'x' : 'y';
        if (a[axis] !== c[axis] || c[axis] !== d[axis]) continue;
        const along = axis === 'x' ? 'y' : 'x';
        assert.ok(Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along]))
          <= Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along])));
      }
    }
  }

  checkRoutes(to);
  checkRoutes({ ...to, x: 605, y: 75 });
  const back = flowEdgePoints(from, { x: 16, y: 30 }, 1);
  assert.deepEqual(back[0], { x: 254, y: 196.5 });
  assert.deepEqual(back.at(-1), { x: 16, y: 46 });
});

test('a crossing leaves a gap in only one connection', () => {
  const routes = [[{ x: 10, y: 25 }, { x: 70, y: 25 }], [{ x: 40, y: 10 }, { x: 40, y: 40 }]];
  assert.deepEqual(flowPaths(routes), ['M 10 25 H 37 M 43 25 H 70', 'M 40 10 V 40']);
});

test('older drafts inherit thumbnail URLs for archived attachments without replacing local files', () => {
  const archive = archiveAsset({
    originalname: 'Зображення.png', mimetype: 'image/png', size: 100,
    filename: 'media-123-456.png',
  });
  const { thumbnail, ...older } = archive;
  const local = { ...older, id: 'local-file', unavailable: false };
  const original = [{ id: 'bot', blocks: [{ id: 'key', assets: [archive] }] }];
  const working = [{ id: 'bot', blocks: [{ id: 'key', assets: [older, local] }] }];
  const result = restoreFlowThumbnails(working, original);
  assert.equal(result[0].blocks[0].assets[0].thumbnail, '/api/workspace/thumbnails/media-123-456.png');
  assert.equal(result[0].blocks[0].assets[1], local);
  assert.equal(working[0].blocks[0].assets[0].thumbnail, undefined);
});
