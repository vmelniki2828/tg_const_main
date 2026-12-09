import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveAsset } from '../server/projection/values.js';
import { restoreFlowThumbnails } from '../server/restore-flow-thumbnails.js';
import { decodeAttachmentName } from '../src/attachment-name.js';
import { arrangeBlocks, suggestCompactLayout } from '../src/arrange-flow.js';
import { canvasGesture, flowBounds, flowEdgePath, flowNodeHeight, moveNode, nodeWidth, zoomAround } from '../src/flow-geometry.js';
import { connectedGroups } from '../src/flow-links.js';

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

test('wheel zoom keeps the world point under the pointer and node movement stays on the canvas', () => {
  const cursor = { x: 300, y: 150 };
  const view = { left: 200, top: 50, zoom: 1 };
  assert.deepEqual(zoomAround(view, 1.5, cursor), { left: 450, top: 150, zoom: 1.5 });
  assert.deepEqual(zoomAround(view, 0, cursor), { left: 0, top: 0, zoom: .05 });
  assert.deepEqual(moveNode({ x: 50, y: 50 }, 30, -70), { x: 80, y: 16 });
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

test('wide branches wrap and scattered scenarios open with an unsaved compact layout', () => {
  const leaves = Array.from({ length: 20 }, (_, index) => ({
    id: 'leaf-' + index, type: 'message', x: 900 + index * 300, y: 100 + index * 300, buttons: [],
  }));
  const block = { id: 'start', type: 'start', x: 60, y: 60, buttons: leaves.map(leaf => ({ id: leaf.id, target: leaf.id })) };
  const blocks = [block, ...leaves];
  const positions = suggestCompactLayout(blocks);
  assert.ok(positions);
  const compact = blocks.map(block => ({ ...block, ...positions.get(block.id) }));
  const bounds = flowBounds(compact);
  assert.ok(bounds.bottom - bounds.top <= 840);
  assert.ok(new Set(leaves.map(leaf => positions.get(leaf.id).x)).size > 1);
  assert.equal(suggestCompactLayout(compact), null);
  assert.equal(blocks[0].x, 60);
});

test('each connection starts on its own row and stays anchored when moving the destination', () => {
  const from = { x: 30, y: 30, assets: [{ name: 'preview' }], buttons: [{ id: 'a' }, { id: 'b' }] };
  const to = { x: 390, y: 55 };
  const first = flowEdgePath(from, to, 0);
  const second = flowEdgePath(from, to, 1);
  assert.match(first, /^M 254 175\.5 H /);
  assert.match(second, /^M 254 196\.5 H /);
  assert.notEqual(first.split(' H ')[1], second.split(' H ')[1]);
  assert.match(flowEdgePath(from, { x: 400, y: 120 }, 0), /^M 254 175\.5 .* V 136 H 400$/);
  assert.match(flowEdgePath(from, { x: 16, y: 30 }, 1), /^M 254 196\.5 .* V 46 H 16$/);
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
