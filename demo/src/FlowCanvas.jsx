import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownRight, CirclePlay, Grip, Hand, Link2, LocateFixed, Maximize, MessageSquare, Minus, Plus, Shapes, Trophy, Undo2, Waypoints } from 'lucide-react';
import { blockTypes } from './data';
import { canvasGesture, clampZoom, flowBounds, flowEdgePath, flowNodeHeight, moveNode,
  nodeHeader, nodeLink, nodeLinkInset, nodePreview, nodeSummary, nodeWidth, zoomAround } from './flow-geometry';
import { connectedGroups, flowLinks } from './flow-links';
import { blockAttachments } from './flow-content';
import FlowBlockList from './FlowBlockList';
import { AttachmentPreview } from './Media';
import { Button, IconButton, SectionTabs } from './ui';

export const blockIcons = { start: CirclePlay, message: MessageSquare, quiz: Trophy, trivia: Shapes };
const keyMovement = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
const center = element => ({ x: element.clientWidth / 2, y: element.clientHeight / 2 });
const views = [['canvas', 'Уся схема'], ['branch', 'Вибрана гілка'], ['list', 'Список']];
const nodeDimensions = {
  '--node-width': nodeWidth + 'px', '--node-header': nodeHeader + 'px', '--node-summary': nodeSummary + 'px',
  '--node-preview': nodePreview + 'px', '--node-link': nodeLink + 'px', '--node-link-inset': nodeLinkInset + 'px',
};

function Node({ block, point, selected, positions, incoming, select, jump, move, announce, highlight }) {
  const Icon = blockIcons[block.type];
  const media = blockAttachments(block);
  const links = flowLinks(block);
  return <article className={'flow-node node-' + block.type + (selected ? ' selected' : '')} data-node-id={block.id}
    style={{ left: point.x, top: point.y }}>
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
      {incoming && <i className="flow-port flow-port-in" aria-hidden="true" />}
      <Icon size={16} /><span>{blockTypes[block.type]}</span><Grip size={16} />
    </button>
    <button type="button" className="node-body" aria-pressed={selected} onClick={select}>
      <strong>{block.title || 'Блок без назви'}</strong><span>{block.text || block.questions[0]?.text || 'Порожнє повідомлення'}</span>
    </button>
    {media.length > 0 && <button className="node-media" type="button" onClick={select}
      aria-label={'Вкладення · ' + block.title}>
      {media.slice(0, 3).map((asset, index) => <AttachmentPreview key={(asset.id || asset.thumbnail || asset.name) + ':' + index} asset={asset} />)}
      {media.length > 3 && <small>+{media.length - 3}</small>}
    </button>}
    {links.length > 0 && <ul className="node-links">
      {links.map(button => <li key={button.id} data-node-output={button.id}>
        {positions.has(button.target) ? <button type="button" onClick={() => jump(button.target)} title={button.label}
          onPointerEnter={() => highlight({ from: block.id, button: button.id })} onPointerLeave={() => highlight(null)}
          onFocus={() => highlight({ from: block.id, button: button.id })} onBlur={() => highlight(null)}>
          <ArrowDownRight size={13} /><span>{button.label || 'Перейти до блоку'}</span>
          <i className="flow-port flow-port-out" aria-hidden="true" />
        </button> : <span className="node-link-label" title={button.label}>
          {button.target === 'url' && <Link2 size={13} />}<span>{button.label || 'Кнопка без назви'}</span>
        </span>}
      </li>)}
    </ul>}
  </article>;
}

function Connections({ blocks, positions, selected, activeLink }) {
  const marker = useId();
  return <svg className="edges" aria-hidden="true">
    <defs><marker id={marker} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L7,4 L0,8" fill="none" stroke="context-stroke" /></marker></defs>
    {blocks.flatMap(block => {
      const from = positions.get(block.id);
      return flowLinks(block).flatMap((button, index) => {
        const to = positions.get(button.target);
        if (!to) return [];
        const current = activeLink?.from === block.id && activeLink.button === button.id;
        const highlighted = activeLink ? current : selected === block.id || selected === button.target;
        return <path key={JSON.stringify([block.id, button.id])} d={flowEdgePath(from, to, index)}
          data-edge-from={block.id} data-edge-button={button.id}
          stroke={highlighted ? '#3159e8' : '#8ca3d1'} strokeWidth={current ? 3 : highlighted ? 2 : 1.35}
          opacity={activeLink && !current ? .52 : 1} fill="none" markerEnd={`url(#${marker})`} />;
      });
    })}
  </svg>;
}

export default function FlowCanvas({ blocks, selected, select, move, add, layoutPreview, canRestoreLayout, layoutVersion, changeLayout }) {
  const [camera, setCamera] = useState({ zoom: 1, left: 0, top: 0 });
  const [mode, setMode] = useState('canvas');
  const [hand, setHand] = useState(false);
  const [dragging, setDragging] = useState(null);
  const [moving, setMoving] = useState(null);
  const [activeLink, setActiveLink] = useState(null);
  const [announcement, announce] = useState('');
  const viewport = useRef(null);
  const pendingCamera = useRef(null);
  const gesture = useRef(null);
  const scaleRef = useRef(1);
  const zoom = camera.zoom;
  const groups = useMemo(() => connectedGroups(blocks), [blocks]);
  const byId = new Map(blocks.map(block => [block.id, block]));
  const branch = groups.find(group => group.includes(selected)) || [];
  const visible = mode === 'branch' ? branch.map(id => byId.get(id)) : blocks;
  const positions = new Map(visible.map(block => [block.id, moving?.id === block.id ? { ...block, ...moving } : block]));
  const incoming = new Set(visible.flatMap(block => flowLinks(block).map(link => link.target)));
  const bounds = flowBounds(positions.values());
  const width = Math.max(920, bounds.right + 48);
  const height = Math.max(550, bounds.bottom + 32);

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
  const lastView = useRef({ mode, layoutVersion });
  useLayoutEffect(() => {
    const changed = mode !== lastView.current.mode || layoutVersion !== lastView.current.layoutVersion;
    lastView.current = { mode, layoutVersion };
    if (changed && mode !== 'list') focusNode(blocks.find(block => block.id === selected), Math.max(.9, scaleRef.current));
  }, [blocks, selected, mode, layoutVersion, focusNode]);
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
    focusNode(byId.get(id), Math.max(zoom, .9));
  }
  function fit() {
    const view = viewport.current;
    const scale = clampZoom(Math.min(1, (view.clientWidth - 28) / Math.max(1, bounds.right - bounds.left),
      (view.clientHeight - 28) / Math.max(1, bounds.bottom - bounds.top)));
    applyCamera({ zoom: scale, left: bounds.left * scale - 14, top: bounds.top * scale - 14 });
  }
  function addBlock() {
    const view = viewport.current;
    const position = moveNode({ x: 0, y: 0 }, (view.scrollLeft + view.clientWidth / 2) / zoom - nodeWidth / 2,
      (view.scrollTop + view.clientHeight / 2) / zoom - 60);
    for (const block of [...blocks].sort((a, b) => a.y - b.y)) {
      const bottom = block.y + flowNodeHeight(block) + 12;
      if (Math.abs(block.x - position.x) < nodeWidth + 12 && position.y < bottom && position.y + 97 > block.y) {
        position.y = bottom;
      }
    }
    add(position);
  }

  return <section className="flow-workspace">
    <div className="flow-view-controls">
      <SectionTabs label="Вигляд конструктора" values={views} value={mode} onChange={view => {
        setActiveLink(null);
        setMode(view);
      }} />
      {mode !== 'list' && !layoutPreview && <div className="row-actions">
        <Button icon={Waypoints} disabled={blocks.length < 2} onClick={() => changeLayout('preview')}>Вирівняти блоки</Button>
        {canRestoreLayout && <IconButton icon={Undo2} label="Повернути попереднє розташування" onClick={() => changeLayout('restore')} />}
      </div>}
    </div>
    {layoutPreview && <div className="flow-layout-preview">
      <p role="status">Перегляд нового розташування</p>
      <div className="row-actions">
        <Button onClick={() => changeLayout('cancel')}>Скасувати</Button>
        <Button variant="primary" onClick={() => changeLayout('apply')}>Застосувати</Button>
      </div>
    </div>}
    {mode === 'list' && <FlowBlockList blocks={blocks} selected={selected} select={select} />}
    <div hidden={mode === 'list'}>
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
      <div className="flow-help">{mode === 'branch' ? <>У гілці {visible.length} блоків · у сценарії {blocks.length}</> :
        <>Коліщатко — масштаб · Ctrl + ліва кнопка або права кнопка — рух полотна · Заголовок — рух блоку</>}</div>
      <div className={['canvas-scroll', hand && 'pan-enabled', dragging && 'is-dragging'].filter(Boolean).join(' ')}
        ref={viewport} tabIndex={0} role="region" aria-label="Полотно конструктора"
        onPointerDownCapture={startGesture} onPointerMove={travel}
        onPointerUp={event => { travel(event); finish(event, true); }}
        onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)}
        onContextMenu={event => event.preventDefault()}
        onClickCapture={event => { if (event.detail && (hand || event.ctrlKey)) event.stopPropagation(); }}>
        <div className="canvas-spacer" style={{ width: width * zoom, height: height * zoom }}>
          <div className="canvas" style={{ ...nodeDimensions, width, height, transform: 'scale(' + zoom + ')' }}>
            <Connections blocks={visible} positions={positions} selected={selected} activeLink={activeLink} />
            {visible.map(block => <Node key={block.id} block={block} point={positions.get(block.id)} selected={selected === block.id} incoming={incoming.has(block.id)}
              positions={positions} select={() => select(block.id)} jump={jump} move={move} announce={announce} highlight={setActiveLink} />)}
          </div>
        </div>
      </div>
    </div>
    <span className="sr-only" role="status">{announcement}</span>
  </section>;
}
