import { blockAttachments } from './flow-content.js';
import { flowLinks } from './flow-links.js';

export const nodeWidth = 224;
export const waterfallColumnGap = 104;
export const nodeHeader = 30;
export const nodeSummary = 53;
export const nodePreview = 48;
export const nodeLink = 21;
export const nodeLinkInset = 3;
const minZoom = .05;
const maxZoom = 2;

export function clampZoom(scale) {
  return Math.max(minZoom, Math.min(maxZoom, scale));
}

export function zoomAround(view, scale, anchor) {
  const zoom = clampZoom(scale);
  const ratio = zoom / view.zoom;
  return { zoom, left: (view.left + anchor.x) * ratio - anchor.x,
    top: (view.top + anchor.y) * ratio - anchor.y };
}

export function expandFlowFrame(frame, bounds, view, { width, height }) {
  const { zoom } = view;
  const left = view.left / zoom, top = view.top / zoom;
  const right = left + width / zoom, bottom = top + height / zoom;
  const margin = 48;
  const next = {
    left: Math.min(frame?.left ?? Infinity, bounds.left - margin),
    top: Math.min(frame?.top ?? Infinity, bounds.top - margin),
    right: Math.max(frame?.right ?? -Infinity, bounds.right + margin),
    bottom: Math.max(frame?.bottom ?? -Infinity, bounds.bottom + margin),
  };
  if ((left - next.left) * zoom < margin) next.left = left - Math.max(width, margin * 2) / zoom;
  if ((top - next.top) * zoom < margin) next.top = top - Math.max(height, margin * 2) / zoom;
  if ((next.right - right) * zoom < margin) next.right = right + Math.max(width, margin * 2) / zoom;
  if ((next.bottom - bottom) * zoom < margin) next.bottom = bottom + Math.max(height, margin * 2) / zoom;
  return next;
}

export function canvasGesture({ button, ctrlKey, pointerType, onNode, onHandle }, handMode) {
  if (button === 1 || button === 2 || (button === 0 && (ctrlKey || handMode))) return 'pan';
  if (button !== 0) return null;
  if (onHandle) return 'move';
  return !onNode && pointerType !== 'touch' ? 'pan' : null;
}

export function moveNode(position, x, y) {
  return { x: position.x + x, y: position.y + y };
}

export function flowBounds(points) {
  const positions = [...points];
  if (!positions.length) return { left: 0, top: 0, right: 0, bottom: 0 };
  return {
    left: Math.min(...positions.map(point => point.x)),
    top: Math.min(...positions.map(point => point.y)),
    right: Math.max(...positions.map(point => point.x + nodeWidth)),
    bottom: Math.max(...positions.map(point => point.y + flowNodeHeight(point))),
  };
}

const bodyHeight = block => nodeHeader + nodeSummary + (blockAttachments(block).length ? nodePreview : 0);

export function flowNodeHeight(block) {
  const count = flowLinks(block).length;
  return 2 + bodyHeight(block) + (count ? 2 * nodeLinkInset + nodeLink * count : 0);
}

export function availableBlockPosition(blocks, position, height) {
  const point = { ...position };
  for (const block of [...blocks].sort((a, b) => a.y - b.y)) {
    const bottom = block.y + flowNodeHeight(block) + 12;
    if (Math.abs(block.x - point.x) < nodeWidth + 12 && point.y < bottom && point.y + height > block.y) {
      point.y = bottom;
    }
  }
  return point;
}

export function flowOutputY(block, index) {
  return 1 + bodyHeight(block) + nodeLinkInset + nodeLink * (index + .5);
}

export function flowEdgePorts(from, to, index, inputY = 1 + nodeHeader / 2) {
  return [{ x: from.x + nodeWidth, y: from.y + flowOutputY(from, index) }, { x: to.x, y: to.y + inputY }];
}

export function flowEdgePoints(from, to, index, inputY) {
  const [start, end] = flowEdgePorts(from, to, index, inputY);
  const { x: x1, y: y1 } = start, { x: x2, y: y2 } = end;
  if (x2 - x1 >= 28) {
    const spacing = (index + 1) / (flowLinks(from).length + 1);
    const middle = x1 + (x2 - x1) * (.22 + .56 * spacing);
    return [start, { x: middle, y: y1 }, { x: middle, y: y2 }, end];
  }
  const outer = 12 + (index % 4) * 3;
  const above = Math.min(from.y, to.y) - outer;
  return [start, { x: x1 + outer, y: y1 }, { x: x1 + outer, y: above },
    { x: x2 - outer, y: above }, { x: x2 - outer, y: y2 }, end];
}
