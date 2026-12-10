import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { expandFlowFrame } from './flow-geometry.js';

export function useFlowViewport(viewport, spacer, bounds, visible) {
  const [zoom, setZoom] = useState(1);
  const frame = useRef(null);
  const content = useRef(bounds);

  const readView = useCallback(() => {
    const surface = viewport.current;
    const current = frame.current;
    const zoom = current?.zoom ?? 1;
    return { zoom, left: (current?.left ?? 0) * zoom + surface.scrollLeft,
      top: (current?.top ?? 0) * zoom + surface.scrollTop };
  }, [viewport]);

  const moveView = useCallback(view => {
    const surface = viewport.current;
    const size = { width: surface.clientWidth, height: surface.clientHeight };
    if (!size.width || !size.height) return;
    const previous = frame.current;
    const next = expandFlowFrame(previous, content.current, view, size);
    const { zoom } = view;
    if (previous?.zoom !== zoom || Object.keys(next).some(key => previous[key] !== next[key])) {
      const style = spacer.current.style;
      style.width = `${(next.right - next.left) * zoom}px`;
      style.height = `${(next.bottom - next.top) * zoom}px`;
      style.setProperty('--flow-zoom', zoom);
      style.setProperty('--flow-x', `${-next.left * zoom}px`);
      style.setProperty('--flow-y', `${-next.top * zoom}px`);
      frame.current = { ...next, zoom };
      if (previous?.zoom !== zoom) setZoom(zoom);
    }
    // Keep the same world point in view when extending the scrollable area above or to the left.
    const left = view.left - next.left * zoom, top = view.top - next.top * zoom;
    if (Math.abs(surface.scrollLeft - left) >= .5 || Math.abs(surface.scrollTop - top) >= .5) {
      surface.scrollTo({ left, top, behavior: 'instant' });
    }
  }, [spacer, viewport]);

  useLayoutEffect(() => {
    content.current = bounds;
    if (visible) moveView(readView());
  }, [bounds, moveView, readView, visible]);

  useEffect(() => {
    if (!visible) return;
    const surface = viewport.current;
    const extend = () => moveView(readView());
    const observer = new ResizeObserver(extend);
    observer.observe(surface);
    // Rebase after native scrollbar dragging or keyboard scrolling has settled.
    let timer;
    const settle = () => {
      clearTimeout(timer);
      timer = setTimeout(extend, 120);
    };
    const event = 'onscrollend' in surface ? 'scrollend' : 'scroll';
    surface.addEventListener(event, event === 'scrollend' ? extend : settle, { passive: true });
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      surface.removeEventListener(event, event === 'scrollend' ? extend : settle);
    };
  }, [moveView, readView, viewport, visible]);

  return { zoom, readView, moveView };
}
