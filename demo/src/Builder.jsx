import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowRight, CirclePlay, Copy, Grip, Hand, History, Link2, Maximize, MessageSquare, Minus, Play, Plus, Rocket, RotateCcw, Send, Shapes, Trash2, Trophy, X } from 'lucide-react';
import { blockTypes, date, newBlock, sources, uid } from './data';
import { loyaltyTarget, startTarget, webUrl } from './domain';
import { Attachment, MediaField } from './Media';
import { BotMark, BotSelect, Button, Confirm, Empty, Field, IconButton, Modal, PageHeader, Status } from './ui';

const icons = { start: CirclePlay, message: MessageSquare, quiz: Trophy, trivia: Shapes };

const attachments = node => node.assets || (node.media ? [node.media] : []);
const loyaltyBlock = { id: loyaltyTarget, type: 'message', title: 'Винагороди за лояльність', questions: [], buttons: [] };

function RenderMessage({ text = '', onLink }) {
  const parts = text.split(/(\[[^\]\n]+\]\([^\s)]+\))/g);
  return parts.map((part, i) => {
    const match = part.match(/^\[([^\]]+)\]\((.+)\)$/);
    const url = match && webUrl(match[2]);
    return url ? <a key={i} href={url} target="_blank" rel="noreferrer" onClick={() => onLink(match[1])}>{match[1]}</a> : part;
  });
}
function QuestionFields({ questions, onChange, notify }) {
  function change(index, patch) { onChange(questions.map((question, current) => current === index ? { ...question, ...patch } : question)); }
  return <div className="question-list">
    {questions.map((question, index) => <fieldset key={index} className="question">
      <legend>Запитання {index + 1}</legend>
      <div className="inline-input"><input aria-label={'Запитання ' + (index + 1)} value={question.text} onChange={e => change(index, { text: e.target.value })} />
        {questions.length > 1 && <IconButton icon={Trash2} label="Видалити запитання" onClick={() => onChange(questions.filter((_, n) => n !== index))} />}</div>
      {question.options.map((option, oi) => <div className="option" key={oi}>
        <input type="radio" name={'correct-' + index} aria-label={'Правильний варіант ' + (oi + 1)} checked={question.correct === oi} onChange={() => change(index, { correct: oi })} />
        <input aria-label={'Варіант ' + (oi + 1)} value={option} onChange={e => change(index, { options: question.options.map((text, n) => n === oi ? e.target.value : text) })} />
        {question.options.length > 2 && <IconButton icon={X} label="Видалити варіант" onClick={() => change(index, {
          options: question.options.filter((_, n) => n !== oi), correct: question.correct > oi ? question.correct - 1 : question.correct === oi ? 0 : question.correct,
        })} />}
      </div>)}
      <Button icon={Plus} onClick={() => change(index, { options: [...question.options, 'Новий варіант'] })}>Варіант відповіді</Button>
      <MediaField label="Вкладення до запитання" value={attachments(question)} onChange={assets => change(index, { assets })} notify={notify} />
    </fieldset>)}
    <Button icon={Plus} onClick={() => onChange([...questions, { text: 'Нове запитання', options: ['Так', 'Ні'], correct: 0 }])}>Додати запитання</Button>
  </div>;
}

function BlockInspector({ block, blocks, update, remove, notify }) {
  if (!block) return <aside className="inspector"><Empty title="Оберіть блок" description="Натисніть блок на полотні, щоб редагувати його." /></aside>;
  function patchButton(id, patch) {
    update({ buttons: block.buttons.map(button => button.id === id ? { ...button, ...patch } : button) });
  }
  return <aside className="inspector">
    <div className="inspector-heading"><div><span className="eyebrow">{blockTypes[block.type]}</span><h2>Редагування блоку</h2></div>
      {block.type !== 'start' && <IconButton icon={Trash2} label="Видалити блок" onClick={remove} />}</div>
    <div className="inspector-body">
      <Field label="Назва блоку"><input value={block.title} onChange={e => update({ title: e.target.value })} /></Field>
      <Field label="Повідомлення" help="Посилання у тексті має формат [назва](https://example.com)."><textarea rows={4} value={block.text} onChange={e => update({ text: e.target.value })} /></Field>
      <MediaField value={attachments(block)} onChange={assets => update({ assets })} notify={notify} />
      {block.type !== 'start' && <Field label="Команда Telegram" help="Наприклад, /bonus."><input value={block.command} onChange={e => update({ command: e.target.value })} /></Field>}
      {block.type === 'quiz' && <QuestionFields questions={block.questions} onChange={questions => update({ questions })} notify={notify} />}
      {block.type === 'trivia' && <Field label="Правильні відповіді" help="Варіанти можна розділити комами."><input value={block.answer} onChange={e => update({ answer: e.target.value })} /></Field>}
      {['quiz','trivia'].includes(block.type) && <>
        <Field label="Після правильної відповіді"><textarea rows={2} value={block.success} onChange={e => update({ success: e.target.value })} /></Field>
        <Field label="Після помилки"><textarea rows={2} value={block.failure} onChange={e => update({ failure: e.target.value })} /></Field>
        <Field label="Перехід після успіху"><select value={block.successTarget || ''} onChange={e => update({ successTarget: e.target.value })}>
          <option value="">Залишитися в блоці</option><option value={loyaltyTarget}>Винагороди за лояльність</option>
          {blocks.filter(b => b.id !== block.id).map(b => <option value={b.id} key={b.id}>{b.title}</option>)}
        </select></Field>
        <a className="button secondary" href="#quizzes">Результати та ваучери</a>
        <label className="checkbox"><input type="checkbox" checked={block.returnToStart} onChange={e => update({ returnToStart: e.target.checked })} /> Показати кнопку повернення на старт</label>
      </>}
      <div className="inspector-section"><h3>Кнопки та переходи</h3></div>
      {block.buttons.map((button, index) => <fieldset className="question" key={button.id}>
        <legend>Кнопка {index + 1}</legend>
        <div className="inline-input"><input aria-label={'Текст кнопки ' + (index + 1)} value={button.label} onChange={e => patchButton(button.id, { label: e.target.value })} />
          <IconButton icon={Trash2} label="Видалити кнопку" onClick={() => update({ buttons: block.buttons.filter(b => b.id !== button.id) })} /></div>
        <Field label="Дія"><select value={button.url || button.target === 'url' ? 'url' : button.target} onChange={e => patchButton(button.id, { target: e.target.value, url: '' })}>
          <option value="">Оберіть перехід</option><option value="url">Відкрити посилання</option>
          <option value={loyaltyTarget}>Винагороди за лояльність</option>
          {blocks.filter(b => b.id !== block.id).map(b => <option value={b.id} key={b.id}>{b.title}</option>)}
        </select></Field>
        {(button.url || button.target === 'url') && <Field label="Посилання"><input type="url" placeholder="https://example.com" value={button.url} onChange={e => patchButton(button.id, { url: e.target.value })} /></Field>}
      </fieldset>)}
      <Button icon={Plus} onClick={() => update({ buttons: [...block.buttons, { id: uid(), label: 'Нова кнопка', target: '', url: '' }] })}>Додати кнопку</Button>
    </div>
  </aside>;
}

export function TestChat({ bot, close, record, log, rewards, start = '', label = 'Чернетка' }) {
  const initial = startTarget(start, bot.blocks);
  const first = initial.loyalty ? loyaltyBlock : initial.block;
  const [blockId, setBlockId] = useState(first.id);
  const [history, setHistory] = useState(() => chatMessages(first));
  const [questionIndex, setQuestionIndex] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [input, setInput] = useState('');
  const [answers, setAnswers] = useState([]);
  const [visited, setVisited] = useState([]);
  const sessionId = useRef(uid());
  const sessionSource = useRef(initial.source);
  const startedAt = useRef(Date.now());
  const block = blockId === loyaltyTarget ? loyaltyBlock : bot.blocks.find(value => value.id === blockId) || first;
  const question = block.questions[questionIndex];
  const scroller = useRef(null);
  useEffect(() => { scroller.current.scrollTop = scroller.current.scrollHeight; }, [history]);
  useEffect(() => { log?.(sessionId.current, [{ type: 'start', blockId: first.id, blockTitle: first.title }], initial.source); }, []);

  function chatMessages(node) {
    const messages = [{ role: 'bot', text: node.id === loyaltyTarget ? rewards(bot.id) : node.text, assets: attachments(node) }];
    if (node.type === 'quiz' && node.questions.length) messages.push({ role: 'bot', text: node.questions[0].text, assets: attachments(node.questions[0]) });
    return messages;
  }

  function enter(target, text, via = null, source = '') {
    const next = target === loyaltyTarget ? loyaltyBlock : bot.blocks.find(value => value.id === target);
    if (!next) return;
    if (source) {
      sessionId.current = uid();
      sessionSource.current = source;
      setVisited([]);
    } else if (text !== 'Назад') setVisited(previous => [...previous, block.id]);
    setBlockId(next.id);
    setQuestionIndex(0);
    setCorrect(0);
    setCompleted(false);
    setAnswers([]);
    startedAt.current = Date.now();
    const messages = [{ role: 'me', text }, ...chatMessages(next)];
    setHistory(items => [...items, ...messages]);
    log?.(sessionId.current, [
      ...(via ? [{ type: 'click', blockId: block.id, buttonId: via.id, buttonTitle: via.label }] : []),
      { type: source ? 'start' : 'enter', blockId: next.id, blockTitle: next.title },
    ], sessionSource.current);
  }
  function answer(index) {
    if (!question || completed) return;
    const isCorrect = index === question.correct;
    const points = correct + Number(isCorrect);
    const nextAnswers = [...answers, { question: question.text, answer: question.options[index], correct: isCorrect }];
    setAnswers(nextAnswers);
    const nextQuestion = block.questions[questionIndex + 1];
    setCorrect(points);
    const messages = [{ role: 'me', text: question.options[index] }];
    log?.(sessionId.current, [{ type: 'answer', blockId: block.id }], sessionSource.current);
    if (nextQuestion) {
      setQuestionIndex(questionIndex + 1);
      messages.push({ role: 'bot', text: nextQuestion.text, assets: attachments(nextQuestion) });
    } else {
      const success = points === block.questions.length;
      const code = record(block, success, Math.round(points / block.questions.length * 100), nextAnswers, Date.now() - startedAt.current);
      messages.push({ role: 'bot', text: (success ? block.success : block.failure) + (code ? '\nВаучер: ' + code : '') });
      setCompleted(true);
    }
    setHistory(items => [...items, ...messages]);
  }
  function send(event) {
    event.preventDefault();
    const text = input.trim();
    if (!text) return;
    setInput('');
    if (text.startsWith('/')) {
      if (text === '/start' || text.startsWith('/start ')) {
        const target = startTarget(text.slice(6), bot.blocks);
        enter(target.loyalty ? loyaltyTarget : target.block.id, text, null, target.source);
        return;
      }
      if (text === '/loyalty') { enter(loyaltyTarget, text); return; }
      const command = bot.blocks.find(b => b.command.trim().replace(/^\//, '').toLowerCase() === text.slice(1).toLowerCase());
      if (command) { enter(command.id, text); return; }
    }
    let response = 'Оберіть кнопку або введіть /start.';
    if (block.type === 'trivia' && !completed) {
      const allowed = block.answer.split(',').map(a => a.trim().toLocaleLowerCase('uk')).filter(Boolean);
      const success = allowed.includes(text.toLocaleLowerCase('uk'));
      const code = record(block, success, success ? 100 : 0, [{ question: block.text, answer: text, correct: success }], Date.now() - startedAt.current);
      response = (success ? block.success : block.failure) + (code ? '\nВаучер: ' + code : '');
      if (success) setCompleted(true);
      log?.(sessionId.current, [{ type: 'answer', blockId: block.id }], sessionSource.current);
    }
    setHistory(items => [...items, { role: 'me', text }, { role: 'bot', text: response }]);
  }
  return <Modal title="Тестовий чат" detail={bot.name + ' · ' + label} close={close}>
    <div className="chat"><div className="chat-history" ref={scroller} role="log" aria-label="Повідомлення чату">
      {history.map((message, index) => <div className={'chat-message ' + message.role} key={index}>
        {message.assets?.map((asset, i) => <Attachment key={asset.id || i} asset={asset} />)}
        <RenderMessage text={message.text} onLink={label => log?.(sessionId.current,
          [{ type: 'click', blockId: block.id, buttonId: 'text:' + block.id + ':' + label, buttonTitle: label }], sessionSource.current)} />
      </div>)}
    </div>
      <div className="chat-choices">
        {block.type === 'quiz' && !completed && question?.options.map((option, index) => <Button key={index} onClick={() => answer(index)}>{option}</Button>)}
        {block.buttons.map(button => button.target === 'url' && webUrl(button.url)
          ? <a className="button secondary" href={webUrl(button.url)} target="_blank" rel="noreferrer" key={button.id} onClick={() => log?.(sessionId.current,
            [{ type: 'click', blockId: block.id, buttonId: button.id, buttonTitle: button.label }], sessionSource.current)}><Link2 size={15} />{button.label}</a>
          : <Button key={button.id} disabled={!button.target || button.target === 'url'} onClick={() => enter(button.target, button.label, button)}>{button.label}</Button>)}
        {visited.length > 0 && <Button onClick={() => { enter(visited.at(-1), 'Назад'); setVisited(previous => previous.slice(0, -1)); }}>Назад</Button>}
        {completed && block.successTarget && (block.type === 'trivia' || correct === block.questions.length) &&
          <Button onClick={() => enter(block.successTarget, 'Продовжити')}>Продовжити</Button>}
        {completed && block.returnToStart && <Button onClick={() => enter(startTarget('', bot.blocks).block.id, '/start', null, sources[0])} icon={RotateCcw}>На старт</Button>}
      </div>
      <form className="chat-input" onSubmit={send}><input aria-label="Повідомлення" placeholder="Написати повідомлення" value={input} onChange={e => setInput(e.target.value)} />
        <Button type="submit" variant="primary" icon={Send}>Надіслати</Button></form>
    </div>
  </Modal>;
}

export default function Builder({ bot, bots, setBot, update, publish, notify, record, log, rewards }) {
  const [selected, setSelected] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [preview, setPreview] = useState('');
  const [previewOptions, setPreviewOptions] = useState(false);
  const [source, setSource] = useState(sources[0]);
  const [startBlock, setStartBlock] = useState('');
  const [versions, setVersions] = useState(false);
  const [deleteBlock, setDeleteBlock] = useState(false);
  const [add, setAdd] = useState(false);
  const [moving, setMoving] = useState(null);
  const [pan, setPan] = useState(false);
  const drag = useRef(null);
  const scrollOrigin = useRef(null);
  const viewport = useRef(null);
  const fit = useRef(false);
  useEffect(() => {
    if (!viewport.current || fit.current) return;
    fit.current = true;
    setZoom(Math.max(.45, Math.min(1, (viewport.current.clientWidth - 14) / viewport.current.scrollWidth)));
  }, []);
  if (!bot) return <><PageHeader title="Конструктор" /><Empty title="Створіть бота, щоб додати сценарій" /></>;
  const blocks = bot.blocks;
  const selectedBlock = blocks.find(block => block.id === selected) || blocks[0];
  const positions = Object.fromEntries(blocks.map(block => [block.id, moving?.id === block.id ? moving : block]));
  const width = Math.max(920, ...Object.values(positions).map(p => p.x + 267));
  const height = Math.max(550, ...Object.values(positions).map(p => p.y + 240));

  function edit(id, patch) { update(bot.id, { blocks: blocks.map(block => block.id === id ? { ...block, ...patch } : block) }); }
  function insert(type) {
    const next = newBlock(type, { x: 45 + blocks.length % 3 * 285, y: 45 + Math.floor(blocks.length / 3) * 215 });
    update(bot.id, { blocks: [...blocks, next] });
    setSelected(next.id);
    setAdd(false);
  }
  function begin(event, block) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected(block.id);
    drag.current = { id: block.id, x: block.x, y: block.y, originX: event.clientX, originY: event.clientY };
  }
  function move(event) {
    const start = drag.current;
    if (!start) return;
    setMoving({ id: start.id, x: Math.max(16, start.x + (event.clientX - start.originX) / zoom),
      y: Math.max(16, start.y + (event.clientY - start.originY) / zoom) });
  }
  function finish() {
    if (drag.current && moving) edit(moving.id, { x: moving.x, y: moving.y });
    drag.current = null;
    setMoving(null);
  }
  function beginPan(event) {
    if (!pan || event.button !== 0 || event.target.closest('button')) return;
    const surface = event.currentTarget;
    surface.setPointerCapture(event.pointerId);
    scrollOrigin.current = { x: event.clientX, y: event.clientY, left: surface.scrollLeft, top: surface.scrollTop };
  }
  function movePan(event) {
    const start = scrollOrigin.current;
    if (!start) return;
    event.currentTarget.scrollTo(start.left + start.x - event.clientX, start.top + start.y - event.clientY);
  }
  const changed = JSON.stringify(bot.blocks) !== JSON.stringify(bot.published);
  const previewBlocks = preview === 'published' ? bot.published : bot.blocks;
  const publishedTarget = startBlock === loyaltyTarget || bot.published.some(block => block.id === startBlock) ? startBlock : '';
  const param = source + ':' + (preview === 'published' ? publishedTarget : startBlock);
  const linked = window.location.origin + '/#preview/' + bot.id + '?' + new URLSearchParams({ start: source + ':' + publishedTarget });
  return <>
    <PageHeader title="Конструктор" description="Блоки, кнопки та переходи у сценарії бота.">
      <BotSelect bots={bots} value={bot.id} onChange={setBot} />
      <Button icon={History} onClick={() => setVersions(true)}>Версії</Button>
      <Button icon={Play} onClick={() => setPreviewOptions(true)}>Тестовий чат</Button>
      <Button variant="primary" icon={Rocket} onClick={() => publish(bot.id)}>Опублікувати</Button>
    </PageHeader>
    <div className="builder panel">
      <div className="builder-toolbar">
        <div className="builder-name"><BotMark bot={bot} /><div><strong>{bot.name}</strong><small>{changed ? 'Зміни в чернетці' : 'Опубліковано · версія ' + bot.revision}</small></div><Status value={bot.status} /></div>
        <div className="row-actions">
          <Button icon={Plus} onClick={() => setAdd(true)}>Блок</Button>
          <IconButton icon={Hand} label="Переміщати полотно" aria-pressed={pan} onClick={() => setPan(value => !value)} />
          <div className="zoom"><IconButton icon={Minus} label="Зменшити масштаб" onClick={() => setZoom(value => Math.max(.45, value - .1))} />
          <span>{Math.round(zoom * 100)}%</span><IconButton icon={Plus} label="Збільшити масштаб" onClick={() => setZoom(value => Math.min(1.5, value + .1))} />
          <IconButton icon={Maximize} label="Вмістити сценарій" onClick={() => {
            setZoom(Math.max(.45, Math.min(1, (viewport.current.clientWidth - 14) / width)));
            viewport.current.scrollTo(0, 0);
          }} /></div>
        </div>
      </div>
      <div className="builder-grid">
        <div className={'canvas-scroll' + (pan ? ' pan-enabled' : '')} ref={viewport} tabIndex={0} role="region" aria-label="Полотно конструктора"
          onPointerDown={beginPan} onPointerMove={movePan} onLostPointerCapture={() => { scrollOrigin.current = null; }}>
          <div className="canvas-spacer" style={{ width: width * zoom, height: height * zoom }}>
            <div className="canvas" style={{ width, height, transform: 'scale(' + zoom + ')' }}>
              <svg className="edges" width={width} height={height} aria-hidden="true">
                <defs><marker id="edge-arrow" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6" fill="none" stroke="#6980c3" /></marker></defs>
                {blocks.flatMap(block => block.buttons.filter(b => positions[b.target]).map(button => {
                  const from = positions[block.id], to = positions[button.target];
                  const start = from.x + 225, end = to.x - 6, lift = Math.max(48, Math.abs(end - start) * .54);
                  return <path key={button.id} d={['M', start, from.y + 65, 'C', start + lift, from.y + 65, end - lift, to.y + 65, end, to.y + 65].join(' ')}
                    stroke={selectedBlock?.id === block.id ? '#3159e8' : '#9aadd6'} strokeWidth="2" fill="none" markerEnd="url(#edge-arrow)" />;
                }))}
              </svg>
              {blocks.map(block => {
                const Icon = icons[block.type], p = positions[block.id];
                return <article className={'flow-node node-' + block.type + (selectedBlock?.id === block.id ? ' selected' : '')} key={block.id} style={{ left: p.x, top: p.y }}>
                  <div className="node-top"><Icon size={16} /><span>{blockTypes[block.type]}</span><button type="button" className="drag-handle" aria-label={'Перемістити ' + block.title}
                    onPointerDown={e => begin(e, block)} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish}
                    onKeyDown={e => { const shift = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[e.key]; if (shift) { e.preventDefault(); edit(block.id, { x: Math.max(16, block.x + shift[0]), y: Math.max(16, block.y + shift[1]) }); } }}><Grip size={16} /></button></div>
                  <button type="button" className="node-body" aria-pressed={selectedBlock?.id === block.id} onClick={() => setSelected(block.id)}><strong>{block.title || 'Блок без назви'}</strong><span>{block.text || 'Порожнє повідомлення'}</span></button>
                  {!!block.buttons.length && <div className="node-foot"><ArrowDownRight size={14} /> {block.buttons.length} {block.buttons.length === 1 ? 'перехід' : 'переходи'}</div>}
                </article>;
              })}
            </div>
          </div>
        </div>
        <BlockInspector block={selectedBlock} blocks={blocks} update={patch => edit(selectedBlock.id, patch)} remove={() => setDeleteBlock(true)} notify={notify} />
      </div>
    </div>
    {add && <Modal title="Додати блок" close={() => setAdd(false)}>
      <div className="choice-list">{['message','quiz','trivia'].map(type => { const Icon = icons[type]; return <button type="button" key={type} onClick={() => insert(type)}><span className="metric-icon tone-blue"><Icon size={19} /></span><strong>{blockTypes[type]}</strong><ArrowRight size={17} /></button>; })}</div>
    </Modal>}
    {previewOptions && <Modal title="Запустити тестовий чат" close={() => setPreviewOptions(false)}>
      <div className="dialog-content stack tight">
        <Field label="Джерело аудиторії"><select value={source} onChange={e => setSource(e.target.value)}>{sources.map(value => <option key={value}>{value}</option>)}</select></Field>
        <Field label="Блок для першого повідомлення"><select value={startBlock} onChange={e => setStartBlock(e.target.value)}>
          <option value="">Стартовий блок</option><option value={loyaltyTarget}>Винагороди за лояльність</option>
          {bot.blocks.map(value => <option key={value.id} value={value.id}>{value.title}</option>)}</select></Field>
        {bot.published.length > 0 && startBlock && !publishedTarget && <p className="muted">У публікації цей блок ще відсутній. Посилання відкриє стартовий блок.</p>}
        {bot.published.length > 0 && <Field label="Локальне посилання на опубліковану версію"><input value={linked} readOnly /></Field>}
      </div>
      <div className="dialog-actions">
        {bot.published.length > 0 && <Button icon={Copy} onClick={async () => {
          try { await navigator.clipboard.writeText(linked); notify('Посилання скопійовано'); } catch { notify('Скопіюйте адресу з поля.'); }
        }}>Копіювати</Button>}
        <Button disabled={!bot.published.length} onClick={() => { setPreviewOptions(false); setPreview('published'); }}>Опублікована</Button>
        <Button variant="primary" onClick={() => { setPreviewOptions(false); setPreview('draft'); }}>Чернетка</Button>
      </div>
    </Modal>}
    {preview && <TestChat bot={{ ...bot, blocks: previewBlocks }} close={() => setPreview('')} start={param} rewards={rewards} label={preview === 'published' ? 'Опублікована версія' : 'Чернетка'}
      log={(...args) => log(bot.id, ...args)} record={(...args) => record(bot.id, ...args)} />}
    {versions && <Modal title="Опубліковані версії" detail="Відновлену чернетку можна переглянути та опублікувати окремою версією." close={() => setVersions(false)}>
      <div className="dialog-content stack tight">
        {!bot.versions?.length && <Empty title="Ще немає публікацій" />}
        {[...(bot.versions || [])].reverse().map(version => <div className="version-row" key={version.revision}><div>
          <strong>Версія {version.revision}</strong><small>{date(version.when)} · {version.blocks.length} блоків</small></div>
          <Button icon={RotateCcw} onClick={() => {
            update(bot.id, { blocks: structuredClone(version.blocks) });
            setVersions(false);
            notify('Версію відкрито як чернетку');
          }}>Відновити в чернетку</Button></div>)}
      </div>
    </Modal>}
    {deleteBlock && <Confirm close={() => setDeleteBlock(false)} title="Видалити блок?" text={selectedBlock.title} onConfirm={() => {
      update(bot.id, { blocks: blocks.filter(b => b.id !== selectedBlock.id).map(b => ({
        ...b, successTarget: b.successTarget === selectedBlock.id ? '' : b.successTarget,
        buttons: b.buttons.map(button => button.target === selectedBlock.id ? { ...button, target: '' } : button),
      })) });
      setSelected(null);
    }} />}
  </>;
}
