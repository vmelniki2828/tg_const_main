import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveAsset } from '../server/projection/values.js';
import { decodeAttachmentName } from '../src/attachment-name.js';
import { arrangeBlocks } from '../src/arrange-flow.js';
import { canvasGesture, flowBounds, moveNode, nodeHeight, nodeWidth, zoomAround } from '../src/flow-geometry.js';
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
  const firstBranch = flowBounds(['a', 'quiz', 'result'].map(id => positions.get(id)));
  assert.ok(positions.get('side-a').y > firstBranch.bottom);
  assert.equal(positions.get('single').y, positions.get('single-two').y);
  assert.ok(positions.get('side-b').x >= positions.get('side-a').x + nodeWidth);
  for (const [id, point] of positions) {
    for (const [otherId, other] of positions) {
      assert.ok(id === otherId || Math.abs(point.x - other.x) >= nodeWidth || Math.abs(point.y - other.y) >= nodeHeight);
    }
  }
});
