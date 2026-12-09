export const nodeWidth = 246;
export const nodeHeight = 214;
const inset = 16;
const minZoom = .05;
const maxZoom = 2;

export function clampZoom(scale) {
  return Math.max(minZoom, Math.min(maxZoom, scale));
}

export function zoomAround(view, scale, anchor) {
  const zoom = clampZoom(scale);
  const ratio = zoom / view.zoom;
  return { zoom, left: Math.max(0, (view.left + anchor.x) * ratio - anchor.x),
    top: Math.max(0, (view.top + anchor.y) * ratio - anchor.y) };
}

export function canvasGesture({ button, ctrlKey, pointerType, onNode, onHandle }, handMode) {
  if (button === 1 || button === 2 || (button === 0 && (ctrlKey || handMode))) return 'pan';
  if (button !== 0) return null;
  if (onHandle) return 'move';
  return !onNode && pointerType !== 'touch' ? 'pan' : null;
}

export function moveNode(position, x, y) {
  return { x: Math.max(inset, position.x + x), y: Math.max(inset, position.y + y) };
}

export function flowBounds(points) {
  const positions = [...points];
  if (!positions.length) return { left: 0, top: 0, right: 0, bottom: 0 };
  return {
    left: Math.min(...positions.map(point => point.x)),
    top: Math.min(...positions.map(point => point.y)),
    right: Math.max(...positions.map(point => point.x + nodeWidth)),
    bottom: Math.max(...positions.map(point => point.y + nodeHeight)),
  };
}
