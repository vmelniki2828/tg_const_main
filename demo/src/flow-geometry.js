export const nodeWidth = 246;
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
