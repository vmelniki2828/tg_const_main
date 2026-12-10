import { t } from './i18n.js';
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownRight, CirclePlay, Grip, Hand, Link2, LocateFixed, Maximize, MessageSquare, Minus, PanelRight, Plus, Shapes, Trophy, Undo2, Waypoints } from 'lucide-react';
import { blockTypes } from './data';
import { availableBlockPosition, canvasGesture, clampZoom, flowBounds, moveNode,
  nodeHeader, nodeLink, nodeLinkInset, nodePreview, nodeSummary, nodeWidth, zoomAround } from './flow-geometry';
import { connectedGroups, flowLinks, transitionTarget } from './flow-links';
import { flowConnections, flowPaths, layoutFlowLinks, routeFlowLinks } from './flow-routing';
import { requestFlowWork } from './flow-worker-client';
import { useFlowViewport } from './use-flow-viewport';
import { blockAttachments, blockSummaryText } from './flow-content';
import FlowBlockList from './FlowBlockList';
import { BlockCheckbox, BlockSelectionBar } from './BlockSelection';
import { AttachmentPreview } from './Media';
import { Button, IconButton } from './ui';

export const blockIcons = { start: CirclePlay, message: MessageSquare, quiz: Trophy, trivia: Shapes };
const keyMovement = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
const center = element => ({ x: element.clientWidth / 2, y: element.clientHeight / 2 });
const edgeSpeed = (point, start, end) => {
  const margin = 42, speed = 24;
  if (point < start + margin) return -speed * Math.min(1, (start + margin - point) / margin);
  if (point > end - margin) return speed * Math.min(1, (point - end + margin) / margin);
  return 0;
};
const views = [['canvas', 'Уся схема'], ['branch', 'Вибрана гілка'], ['list', 'Список']];
const nodeDimensions = {
  '--node-width': nodeWidth + 'px', '--node-header': nodeHeader + 'px', '--node-summary': nodeSummary + 'px',
  '--node-preview': nodePreview + 'px', '--node-link': nodeLink + 'px', '--node-link-inset': nodeLinkInset + 'px',
};

function Node({ block, point, selected, positions, incoming, select, jump, move, edit, announce, highlight, selection, validationAttempt }) {
  const Icon = blockIcons[block.type];
  const media = blockAttachments(block);
  const links = flowLinks(block);
  const checkboxId = useId();
  const Body = selection ? 'label' : 'button';
  const bodyControl = selection ? { htmlFor: checkboxId } : { type: 'button', onClick: edit };
  const highlighted = selection ? selection.ids.has(block.id) : selected;
  return <article className={'flow-node node-' + block.type + (highlighted ? ' selected' : '')} data-node-id={block.id}
    data-validation-error={validationAttempt} style={{ left: point.x, top: point.y }}>
    {incoming?.map(({ inputY }) => <i key={inputY} className="flow-port flow-port-in"
      style={{ top: inputY - 1 }} aria-hidden="true" />)}
    {selection ? <label className="node-top node-selection">
      <Icon size={16} /><span>{t(blockTypes[block.type])}</span><BlockCheckbox id={checkboxId} block={block} selection={selection} />
    </label> : <button type="button" className="node-top drag-handle" data-node-drag
      aria-label={t("Перемістити блок «{title}» стрілками", { title: block.title })} onClick={select}
      onKeyDown={event => {
        const offset = keyMovement[event.key];
        if (!offset) return;
        event.preventDefault();
        select();
        move(block.id, moveNode(block, ...offset));
        announce(t("Переміщено блок «{title}»", { title: block.title }));
      }}>
      <Icon size={16} /><span>{t(blockTypes[block.type])}</span><Grip size={16} />
    </button>}
    <Body className="node-body" aria-pressed={selection ? undefined : selected} {...bodyControl}>
      <strong>{block.title || t("Блок без назви")}</strong><span>{blockSummaryText(block) || t("Порожнє повідомлення")}</span>
    </Body>
    {media.length > 0 && <Body className="node-media" aria-label={selection ? undefined : t("Вкладення · ") + block.title} {...bodyControl}>
      {media.slice(0, 3).map((asset, index) => <AttachmentPreview key={(asset.id || asset.thumbnail || asset.name) + ':' + index} asset={asset} defer />)}
      {media.length > 3 && <small>+{media.length - 3}</small>}
    </Body>}
    {links.length > 0 && <ul className="node-links">
      {links.map(button => {
        const label = button.onSuccess ? t(button.label) : button.label;
        const target = transitionTarget(button);
        return <li key={button.id} data-node-output={button.id}>
          {positions.has(target) ? <button type="button" onClick={() => jump(target)} title={label}
            onPointerEnter={() => highlight({ from: block.id, button: button.id })} onPointerLeave={() => highlight(null)}
            onFocus={() => highlight({ from: block.id, button: button.id })} onBlur={() => highlight(null)}>
            <ArrowDownRight size={13} /><span>{label || t("Перейти до блоку")}</span>
            <i className="flow-port flow-port-out" aria-hidden="true" />
          </button> : <span className="node-link-label" title={label}>
            {button.target === 'url' && <Link2 size={13} />}<span>{label || t("Кнопка без назви")}</span>
          </span>}
        </li>;
      })}
    </ul>}
    {validationAttempt !== undefined && <span key={validationAttempt} className="flow-validation-pulse" aria-hidden="true" />}
  </article>;
}

function Connections({ links, paths, selected, activeLink }) {
  const marker = useId();
  return <svg className="edges" aria-hidden="true">
    <defs><marker id={marker} markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L7,4 L0,8" fill="none" stroke="context-stroke" /></marker></defs>
    {links.map(({ from, to, button }, index) => {
      const current = activeLink?.from === from.id && activeLink.button === button.id;
      const highlighted = activeLink ? current : selected === from.id || selected === to.id;
      return <path key={JSON.stringify([from.id, button.id])} d={paths[index]}
        data-edge-from={from.id} data-edge-to={to.id} data-edge-button={button.id}
        stroke={highlighted ? '#3159e8' : '#8ca3d1'} strokeWidth={current ? 2.2 : highlighted ? 1.7 : 1.3}
        opacity={activeLink && !current ? .52 : 1} fill="none" markerEnd={`url(#${marker})`} />;
    })}
  </svg>;
}

export default function FlowCanvas({
  blocks, selected, select, move, add, layoutPreview, canRestoreLayout, layoutVersion, changeLayout,
  identity, actions, inspectorOpen, setInspectorOpen, renderInspector, selection, publicationError,
}) {
  const [mode, setMode] = useState('canvas');
  const [hand, setHand] = useState(false);
  const [dragging, setDragging] = useState(null);
  const [moving, setMoving] = useState(null);
  const [activeLink, setActiveLink] = useState(null);
  const [announcement, announce] = useState('');
  const [routed, setRouted] = useState(null);
  const viewport = useRef(null);
  const spacer = useRef(null);
  const controls = useRef(null);
  const inspector = useRef(null);
  const inspectorToggle = useRef(null);
  const inspectorId = useId();
  const gesture = useRef(null);
  const autoScrollFrame = useRef(0);
  const selecting = Boolean(selection);
  const showInspector = inspectorOpen && !selecting;
  const groups = useMemo(() => connectedGroups(blocks), [blocks]);
  const byId = useMemo(() => new Map(blocks.map(block => [block.id, block])), [blocks]);
  const branch = groups.find(group => group.includes(selected));
  const visible = useMemo(() => {
    if (mode !== 'branch') return blocks;
    const ids = new Set(branch);
    return blocks.filter(block => ids.has(block.id));
  }, [mode, branch, blocks]);
  const positions = useMemo(() => new Map(visible.map(block => [block.id, moving?.id === block.id ? { ...block, ...moving } : block])),
    [visible, moving]);
  const { links, incoming } = useMemo(() => flowConnections(positions), [positions]);
  const routes = useMemo(() => routed?.positions === positions ? routed.routes : routeFlowLinks(null, positions, links),
    [routed, positions, links]);
  const paths = useMemo(() => routed?.positions === positions ? routed.paths : flowPaths(routes, { crossings: false }),
    [routed, positions, routes]);
  const bounds = useMemo(() => {
    const area = flowBounds(positions.values());
    for (const route of routes) {
      for (const point of route) {
        area.left = Math.min(area.left, point.x);
        area.top = Math.min(area.top, point.y);
        area.right = Math.max(area.right, point.x);
        area.bottom = Math.max(area.bottom, point.y);
      }
    }
    return area;
  }, [positions, routes]);
  const { zoom, readView, moveView } = useFlowViewport(viewport, spacer, bounds, mode !== 'list');

  useEffect(() => {
    if (moving || mode === 'list' || !links.length) return;
    let cancel, active = true;
    const done = result => { if (active) setRouted({ positions, ...result }); };
    const timer = setTimeout(() => {
      cancel = requestFlowWork('routes', [...positions.values()], done, () => {
        void layoutFlowLinks(positions, links).then(done)
          .catch(error => console.warn('Unable to initialize flow routing', error));
      });
    }, 120);
    return () => { active = false; clearTimeout(timer); cancel?.(); };
  }, [positions, links, mode, moving]);

  useEffect(() => {
    if (selecting) setHand(false);
  }, [selecting]);

  const focusNode = useCallback((block, scale) => {
    if (!block) return;
    const view = center(viewport.current);
    moveView({ zoom: scale, left: (block.x + nodeWidth / 2) * scale - view.x,
      top: (block.y + 70) * scale - view.y });
  }, [moveView]);
  const initial = useRef(byId.get(selected) || blocks[0]);
  useLayoutEffect(() => { focusNode(initial.current, 1); }, [focusNode]);
  const lastView = useRef({ mode, layoutVersion, publicationError });
  useLayoutEffect(() => {
    const changed = mode !== lastView.current.mode || layoutVersion !== lastView.current.layoutVersion;
    const newError = publicationError && publicationError !== lastView.current.publicationError;
    lastView.current = { mode, layoutVersion, publicationError };
    if (newError && mode === 'list') setMode('canvas');
    if ((changed || newError) && mode !== 'list') {
      focusNode(byId.get(selected) ?? byId.get(initial.current?.id), Math.max(.9, readView().zoom));
    }
  }, [byId, selected, mode, layoutVersion, publicationError, focusNode, readView]);
  const previous = useRef(blocks);
  useLayoutEffect(() => {
    if (blocks.length > previous.current.length && !previous.current.some(block => block.id === selected)) {
      focusNode(blocks.find(block => block.id === selected), Math.max(readView().zoom, .9));
    }
    previous.current = blocks;
  }, [blocks, selected, focusNode, readView]);

  const zoomAt = useCallback((multiplier, anchor) => {
    const surface = viewport.current;
    const current = readView();
    moveView(zoomAround(current, current.zoom * multiplier, anchor || center(surface)));
  }, [moveView, readView]);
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
  useEffect(() => () => cancelAnimationFrame(autoScrollFrame.current), []);

  function startGesture(event) {
    if (gesture.current || !event.isPrimary) return;
    const node = event.target.closest('[data-node-id]');
    const mode = canvasGesture({ button: event.button, ctrlKey: event.ctrlKey, pointerType: event.pointerType,
      onNode: Boolean(node), onHandle: Boolean(event.target.closest('[data-node-drag]')) }, hand);
    if (!mode) return;
    const surface = viewport.current;
    const block = mode === 'move' ? positions.get(node.dataset.nodeId) : null;
    event.preventDefault();
    surface.focus({ preventScroll: true });
    surface.setPointerCapture(event.pointerId);
    gesture.current = { mode, id: event.pointerId, x: event.clientX, y: event.clientY, view: readView(), block };
    if (block) select(block.id);
    setDragging(mode);
  }
  function dragBlock(start, x, y) {
    const current = readView();
    const point = moveNode(start.block, (x - start.x + current.left - start.view.left) / current.zoom,
      (y - start.y + current.top - start.view.top) / current.zoom);
    start.moved = point;
    setMoving({ ...point, id: start.block.id });
  }
  function scrollWhileDragging() {
    autoScrollFrame.current = 0;
    const start = gesture.current;
    if (!start?.moved) return;
    const { x, y } = start.pointer;
    const bounds = viewport.current.getBoundingClientRect();
    const dx = edgeSpeed(x, bounds.left, bounds.right), dy = edgeSpeed(y, bounds.top, bounds.bottom);
    if (!dx && !dy) return;
    const current = readView();
    moveView({ ...current, left: current.left + dx, top: current.top + dy });
    dragBlock(start, x, y);
    autoScrollFrame.current = requestAnimationFrame(scrollWhileDragging);
  }
  function travel(event) {
    const start = gesture.current;
    if (start?.id !== event.pointerId) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (start.mode === 'pan') {
      moveView({ ...start.view, left: start.view.left - dx, top: start.view.top - dy });
    } else if (start.moved || Math.hypot(dx, dy) >= 4) {
      start.pointer = { x: event.clientX, y: event.clientY };
      dragBlock(start, start.pointer.x, start.pointer.y);
      if (!autoScrollFrame.current) autoScrollFrame.current = requestAnimationFrame(scrollWhileDragging);
    }
  }
  function finish(event, save) {
    const start = gesture.current;
    if (start?.id !== event.pointerId) return;
    gesture.current = null;
    cancelAnimationFrame(autoScrollFrame.current);
    autoScrollFrame.current = 0;
    setDragging(null);
    setMoving(null);
    if (save && start.moved) {
      move(start.block.id, start.moved);
      announce(t("Переміщено блок «{title}»", { title: start.block.title }));
    }
  }
  useLayoutEffect(() => {
    if (!showInspector) return;
    const surface = viewport.current;
    const node = surface.querySelector('.flow-node.selected');
    if (node && surface.clientWidth && inspector.current.offsetLeft >= surface.clientWidth) {
      const clippedWidth = node.getBoundingClientRect().right - surface.getBoundingClientRect().right;
      if (clippedWidth > 0) surface.scrollLeft += clippedWidth + 12;
    }
    inspector.current.focus({ preventScroll: true });
  }, [showInspector]);

  function edit(id) {
    select(id);
    setInspectorOpen(true);
  }
  function closeInspector() {
    setInspectorOpen(false);
    inspectorToggle.current?.focus();
  }
  function jump(id) {
    select(id);
    focusNode(byId.get(id), Math.max(zoom, .9));
  }
  function fit() {
    const view = viewport.current;
    const scale = clampZoom(Math.min(1, (view.clientWidth - 28) / Math.max(1, bounds.right - bounds.left),
      (view.clientHeight - controls.current.offsetHeight - 28) / Math.max(1, bounds.bottom - bounds.top)));
    moveView({ zoom: scale, left: bounds.left * scale - 14, top: bounds.top * scale - 14 });
  }
  function addBlock() {
    const view = viewport.current;
    const current = readView();
    const position = { x: (current.left + view.clientWidth / 2) / current.zoom - nodeWidth / 2,
      y: (current.top + view.clientHeight / 2) / current.zoom - 60 };
    add(availableBlockPosition(blocks, position, 97));
  }

  return <section className="builder" aria-label={t("Конструктор сценарію")}>
    <header className="builder-toolbar">
      <div className="builder-identity">{identity}</div>
      <div className="builder-actions">{actions}</div>
      <div className="builder-tools">
        <select aria-label={t("Вигляд конструктора")} value={mode} onChange={event => {
          setActiveLink(null);
          setMode(event.target.value);
        }}>
          {views.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
        </select>
        {mode !== 'list' && <>
          <select className="builder-block-picker" aria-label={t("Перейти до блоку")} value={selected || ''} onChange={event => jump(event.target.value)}>
            {!selected && <option value="">{t("Перейти до блоку")}</option>}
            {blocks.map(block => <option key={block.id} value={block.id}>{block.title || t("Блок без назви")}</option>)}
          </select>
          {!selection && <IconButton icon={Plus} label={t("Додати блок")} onClick={addBlock} />}
          {!selection && !layoutPreview && <IconButton icon={Waypoints} label={t("Вирівняти блоки")} disabled={blocks.length < 2} onClick={() => changeLayout('preview')} />}
          {!selection && canRestoreLayout && !layoutPreview && <IconButton icon={Undo2} label={t("Повернути попереднє розташування")} onClick={() => changeLayout('restore')} />}
        </>}
        {!selection && <IconButton icon={PanelRight} label={t("Редактор блоку")} aria-expanded={showInspector} aria-controls={inspectorId}
          ref={inspectorToggle} onClick={showInspector ? closeInspector : () => setInspectorOpen(true)} />}
      </div>
    </header>
    {selection && mode !== 'list' && <BlockSelectionBar selection={selection} blocks={visible} />}
    <div className={'builder-grid' + (showInspector ? ' with-inspector' : '')}>
      <div className="flow-workspace">
        {mode === 'list' && <FlowBlockList blocks={blocks} selected={selected} select={edit} selection={selection} />}
        <div className="flow-viewport" hidden={mode === 'list'}>
          <div className={['canvas-scroll', hand && 'pan-enabled', dragging && 'is-dragging'].filter(Boolean).join(' ')}
            ref={viewport} tabIndex={0} role="region" aria-label={t("Полотно конструктора")}
            onPointerMove={travel}
            onPointerUp={event => { travel(event); finish(event, true); }}
            onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)}
            onContextMenu={event => event.preventDefault()}
            onClickCapture={event => { if (event.detail && (hand || event.ctrlKey)) event.stopPropagation(); }}>
            <div className="canvas-spacer" ref={spacer} onPointerDownCapture={startGesture}>
              <div className="canvas" style={nodeDimensions}>
                <Connections links={links} paths={paths} selected={selected} activeLink={activeLink} />
                {visible.map(block => <Node key={block.id} block={block} point={positions.get(block.id)} selected={selected === block.id} incoming={incoming.get(block.id)}
                  positions={positions} select={() => select(block.id)} edit={() => edit(block.id)} jump={jump} move={move}
                  announce={announce} highlight={setActiveLink} selection={selection}
                  validationAttempt={block.id === publicationError?.blockId ? publicationError.attempt : undefined} />)}
              </div>
            </div>
          </div>
          <div className="flow-dock" ref={controls}>
            {layoutPreview && !selection && <div className="flow-layout-preview">
              <span role="status">{t("Компактний перегляд")}</span>
              <Button onClick={() => changeLayout('cancel')}>{t("Початкові позиції")}</Button>
              <Button variant="primary" onClick={() => changeLayout('apply')}>{t("Застосувати")}</Button>
            </div>}
            <div className="flow-camera" role="group" aria-label={t("Керування полотном")}>
              <IconButton icon={LocateFixed} label={t("Показати вибраний блок")} disabled={!selected} onClick={() => jump(selected)} />
              <IconButton icon={Hand} label={t("Режим переміщення полотна")} aria-pressed={hand}
                title={t("Рух полотна · Ctrl + ліва кнопка або права кнопка")} onClick={() => setHand(value => !value)} />
              <IconButton icon={Minus} label={t("Зменшити масштаб")} onClick={() => zoomAt(1 / 1.2)} />
              <span aria-label={t("Масштаб")}>{Math.round(zoom * 100)}%</span>
              <IconButton icon={Plus} label={t("Збільшити масштаб")} onClick={() => zoomAt(1.2)} />
              <IconButton icon={Maximize} label={t("Вмістити сценарій")} onClick={fit} />
            </div>
          </div>
        </div>
      </div>
      <aside className="inspector" id={inspectorId} ref={inspector} hidden={!showInspector} tabIndex={-1}
        aria-label={t("Редактор блоку")} onKeyDown={event => { if (event.key === 'Escape') closeInspector(); }}>
        {showInspector && renderInspector(closeInspector)}
      </aside>
    </div>
    <span className="sr-only" role="status">{announcement}</span>
  </section>;
}
