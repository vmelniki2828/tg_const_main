import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveAsset } from '../server/projection/values.js';
import { decodeAttachmentName } from '../src/attachment-name.js';
import { canvasGesture, moveNode, zoomAround } from '../src/flow-geometry.js';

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
