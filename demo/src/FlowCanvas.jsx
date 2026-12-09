import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDownRight, CirclePlay, Grip, Hand, Link2, LocateFixed, Maximize, MessageSquare, Minus, Plus, Shapes, Trophy } from 'lucide-react';
import { blockTypes } from './data';
import { canvasGesture, clampZoom, moveNode, nodeWidth, zoomAround } from './flow-geometry';
import { Button, IconButton } from './ui';

export const blockIcons = { start: CirclePlay, message: MessageSquare, quiz: Trophy, trivia: Shapes };
const keyMovement = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
const center = element => ({ x: element.clientWidth / 2, y: element.clientHeight / 2 });

function Node({ block, point, selected, positions, select, jump, move, announce }) {
  const Icon = blockIcons[block.type];
  return <article className={'flow-node node-' + block.type + (selected ? ' selected' : '')} data-node-id={block.id}
    style={{ left: point.x, top: point.y, width: nodeWidth }}>
    <button type="button" className="node-top drag-handle" data-node-drag
      aria-label={'Перемістити блок «' + block.title + '» стрілками'} onClick={select}
      onKeyDown={event => {
        const offset = keyMovement[event.key];
        if (!offset) return;
        event.preventDefault();
        select();
        move(block.id, moveNode(block, ...offset));
        announce('Переміщено блок «' + block.title + '»');
      }}>
      <Icon size={16} /><span>{blockTypes[block.type]}</span><Grip size={16} />
    </button>
    <button type="button" className="node-body" aria-pressed={selected} onClick={select}>
      <strong>{block.title || 'Блок без назви'}</strong><span>{block.text || block.questions[0]?.text || 'Порожнє повідомлення'}</span>
    </button>
    {block.buttons.length > 0 && <ul className="node-links">
      {block.buttons.slice(0, 3).map(button => <li key={button.id}>
        {positions.has(button.target) ? <button type="button" onClick={() => jump(button.target)} title={button.label}>
          <ArrowDownRight size={13} /><span>{button.label || 'Перейти до блоку'}</span>
        </button> : <span className="node-link-label" title={button.label}>
          {button.target === 'url' && <Link2 size={13} />}<span>{button.label || 'Кнопка без назви'}</span>
        </span>}
      </li>)}
      {block.buttons.length > 3 && <li><button type="button" onClick={select}>Ще {block.buttons.length - 3} · редагувати</button></li>}
    </ul>}
  </article>;
}

function Connections({ blocks, positions, selected }) {
  const marker = useId();
  return <svg className="edges" aria-hidden="true">
    <defs><marker id={marker} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L7,4 L0,8" fill="none" stroke="context-stroke" /></marker></defs>
    {blocks.flatMap(block => {
      const from = positions.get(block.id);
      const links = block.successTarget ? [...block.buttons, { id: 'success', target: block.successTarget }] : block.buttons;
      return links.flatMap(button => {
        const to = positions.get(button.target);
        if (!to) return [];
        const side = to.x >= from.x ? 1 : -1;
        const x1 = from.x + (side > 0 ? nodeWidth : 0), x2 = to.x + (side < 0 ? nodeWidth : 0);
        const y1 = from.y + 49, y2 = to.y + 49;
        const bend = side * Math.max(54, Math.abs(x2 - x1) * .45);
        const highlighted = selected === block.id || selected === button.target;
        return <path key={JSON.stringify([block.id, button.id])} d={`M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`}
          stroke={highlighted ? '#3159e8' : '#8ca3d1'} strokeWidth={highlighted ? 2.5 : 1.7} fill="none" markerEnd={`url(#${marker})`} />;
      });
    })}
  </svg>;
}

export default function FlowCanvas({ blocks, selected, select, move, add }) {
  const [camera, setCamera] = useState({ zoom: 1, left: 0, top: 0 });
  const [hand, setHand] = useState(false);
  const [dragging, setDragging] = useState(null);
  const [moving, setMoving] = useState(null);
  const [announcement, announce] = useState('');
  const viewport = useRef(null);
  const pendingCamera = useRef(null);
  const gesture = useRef(null);
  const scaleRef = useRef(1);
  const zoom = camera.zoom;
  const positions = new Map(blocks.map(block => [block.id, moving?.id === block.id ? moving : block]));
  const width = Math.max(920, ...Array.from(positions.values(), point => point.x + nodeWidth + 48));
  const height = Math.max(550, ...Array.from(positions.values(), point => point.y + 220));

  const applyCamera = useCallback(next => {
    pendingCamera.current = next;
    setCamera(next);
  }, []);
  useLayoutEffect(() => {
    viewport.current.scrollTo(camera.left, camera.top);
    scaleRef.current = camera.zoom;
    pendingCamera.current = null;
  }, [camera]);

  const focusNode = useCallback((block, scale) => {
    if (!block) return;
    const view = center(viewport.current);
    applyCamera({ zoom: scale, left: (block.x + nodeWidth / 2) * scale - view.x,
      top: (block.y + 70) * scale - view.y });
  }, [applyCamera]);
  const initial = useRef(blocks.find(block => block.type === 'start') || blocks[0]);
  useLayoutEffect(() => { focusNode(initial.current, 1); }, [focusNode]);
  const previous = useRef(blocks);
  useLayoutEffect(() => {
    if (blocks.length > previous.current.length && !previous.current.some(block => block.id === selected)) {
      focusNode(blocks.find(block => block.id === selected), Math.max(scaleRef.current, .9));
    }
    previous.current = blocks;
  }, [blocks, selected, focusNode]);

  const zoomAt = useCallback((multiplier, anchor) => {
    const surface = viewport.current;
    const current = pendingCamera.current || { zoom: scaleRef.current, left: surface.scrollLeft, top: surface.scrollTop };
    applyCamera(zoomAround(current, current.zoom * multiplier, anchor || center(surface)));
  }, [applyCamera]);
  useEffect(() => {
    const surface = viewport.current;
    function onWheel(event) {
      event.preventDefault();
      if (gesture.current || !event.deltaY) return;
      const bounds = surface.getBoundingClientRect();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? surface.clientHeight : 1);
      zoomAt(Math.exp(Math.max(-.5, Math.min(.5, -delta * .002))), { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
    }
    surface.addEventListener('wheel', onWheel, { passive: false });
    return () => surface.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  function startGesture(event) {
    if (gesture.current || !event.isPrimary) return;
    const node = event.target.closest('[data-node-id]');
    const mode = canvasGesture({ button: event.button, ctrlKey: event.ctrlKey, pointerType: event.pointerType,
      onNode: Boolean(node), onHandle: Boolean(event.target.closest('[data-node-drag]')) }, hand);
    if (!mode) return;
    const surface = event.currentTarget;
    const block = mode === 'move' ? positions.get(node.dataset.nodeId) : null;
    event.preventDefault();
    surface.focus({ preventScroll: true });
    surface.setPointerCapture(event.pointerId);
    gesture.current = { mode, id: event.pointerId, x: event.clientX, y: event.clientY,
      left: surface.scrollLeft, top: surface.scrollTop, block };
    if (block) select(block.id);
    setDragging(mode);
  }
  function travel(event) {
    const start = gesture.current;
    if (start?.id !== event.pointerId) return;
    const surface = event.currentTarget;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (start.mode === 'pan') {
      surface.scrollTo(start.left - dx, start.top - dy);
    } else if (start.moved || Math.hypot(dx, dy) >= 4) {
      const point = moveNode(start.block, (dx + surface.scrollLeft - start.left) / zoom,
        (dy + surface.scrollTop - start.top) / zoom);
      start.moved = point;
      setMoving({ ...point, id: start.block.id });
    }
  }
  function finish(event, save) {
    const start = gesture.current;
    if (start?.id !== event.pointerId) return;
    gesture.current = null;
    setDragging(null);
    setMoving(null);
    if (save && start.moved) {
      move(start.block.id, start.moved);
      announce('Переміщено блок «' + start.block.title + '»');
    }
  }
  function jump(id) {
    select(id);
    focusNode(positions.get(id), Math.max(zoom, .9));
  }
  function fit() {
    const view = viewport.current;
    const scale = clampZoom(Math.min(1, (view.clientWidth - 14) / width, (view.clientHeight - 14) / height));
    applyCamera({ zoom: scale, left: 0, top: 0 });
  }
  function addBlock() {
    const view = viewport.current;
    const position = moveNode({ x: 0, y: 0 }, (view.scrollLeft + view.clientWidth / 2) / zoom - nodeWidth / 2,
      (view.scrollTop + view.clientHeight / 2) / zoom - 60);
    while (blocks.some(block => Math.abs(block.x - position.x) < nodeWidth + 10 && Math.abs(block.y - position.y) < 190)) {
      position.y += 200;
    }
    add(position);
  }

  return <section className="flow-workspace">
    <div className="flow-controls">
      <select aria-label="Перейти до блоку" value={selected || ''} onChange={event => jump(event.target.value)}>
        {!selected && <option value="">Перейти до блоку</option>}
        {blocks.map(block => <option key={block.id} value={block.id}>{block.title || 'Блок без назви'}</option>)}
      </select>
      <div className="row-actions">
        <Button icon={Plus} onClick={addBlock}>Блок</Button>
        <IconButton icon={LocateFixed} label="Показати вибраний блок" disabled={!selected} onClick={() => jump(selected)} />
        <IconButton icon={Hand} label="Режим переміщення полотна" aria-pressed={hand} onClick={() => setHand(value => !value)} />
        <div className="zoom">
          <IconButton icon={Minus} label="Зменшити масштаб" onClick={() => zoomAt(1 / 1.2)} />
          <span aria-label="Масштаб">{Math.round(zoom * 100)}%</span>
          <IconButton icon={Plus} label="Збільшити масштаб" onClick={() => zoomAt(1.2)} />
          <IconButton icon={Maximize} label="Вмістити сценарій" onClick={fit} />
        </div>
      </div>
    </div>
    <div className="flow-help">Коліщатко — масштаб · Ctrl + ліва кнопка або права кнопка — рух полотна · Заголовок — рух блоку</div>
    <div className={['canvas-scroll', hand && 'pan-enabled', dragging && 'is-dragging'].filter(Boolean).join(' ')}
      ref={viewport} tabIndex={0} role="region" aria-label="Полотно конструктора"
      onPointerDownCapture={startGesture} onPointerMove={travel}
      onPointerUp={event => { travel(event); finish(event, true); }}
      onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)}
      onContextMenu={event => event.preventDefault()}
      onClickCapture={event => { if (event.detail && (hand || event.ctrlKey)) event.stopPropagation(); }}>
      <div className="canvas-spacer" style={{ width: width * zoom, height: height * zoom }}>
        <div className="canvas" style={{ width, height, transform: 'scale(' + zoom + ')' }}>
          <Connections blocks={blocks} positions={positions} selected={selected} />
          {blocks.map(block => <Node key={block.id} block={block} point={positions.get(block.id)} selected={selected === block.id}
            positions={positions} select={() => select(block.id)} jump={jump} move={move} announce={announce} />)}
        </div>
      </div>
    </div>
    <span className="sr-only" role="status">{announcement}</span>
  </section>;
}
