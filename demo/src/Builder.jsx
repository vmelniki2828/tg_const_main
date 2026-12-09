import { t } from './i18n.js';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Copy, History, Link2, Play, Plus, Rocket, RotateCcw, Send, Trash2, X } from 'lucide-react';
import { blockTypes, date, newBlock, sources, uid } from './data';
import { loyaltyTarget, startTarget, webUrl } from './domain';
import { Attachment, MediaField } from './Media';
import { BotSelect, Button, Confirm, Empty, Field, IconButton, Modal, PageHeader, Status } from './ui';
import FlowCanvas, { blockIcons } from './FlowCanvas';
import { arrangeBlocks, suggestCompactLayout } from './arrange-flow';
import { attachmentsOf as attachments } from './flow-content';
import { moveNode } from './flow-geometry';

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
      <legend>{t("Запитання")} {index + 1}</legend>
      <div className="inline-input"><input aria-label={t("Запитання ") + (index + 1)} value={question.text} onChange={e => change(index, { text: e.target.value })} />
        {questions.length > 1 && <IconButton icon={Trash2} label={t("Видалити запитання")} onClick={() => onChange(questions.filter((_, n) => n !== index))} />}</div>
      {question.options.map((option, oi) => <div className="option" key={oi}>
        <input type="radio" name={'correct-' + index} aria-label={t("Правильний варіант ") + (oi + 1)} checked={question.correct === oi} onChange={() => change(index, { correct: oi })} />
        <input aria-label={t("Варіант ") + (oi + 1)} value={option} onChange={e => change(index, { options: question.options.map((text, n) => n === oi ? e.target.value : text) })} />
        {question.options.length > 2 && <IconButton icon={X} label={t("Видалити варіант")} onClick={() => change(index, {
          options: question.options.filter((_, n) => n !== oi), correct: question.correct > oi ? question.correct - 1 : question.correct === oi ? 0 : question.correct,
        })} />}
      </div>)}
      <Button icon={Plus} onClick={() => change(index, { options: [...question.options, 'Новий варіант'] })}>{t("Варіант відповіді")}</Button>
      <MediaField label={t("Вкладення до запитання")} value={attachments(question)} onChange={assets => change(index, { assets })} notify={notify} />
    </fieldset>)}
    <Button icon={Plus} onClick={() => onChange([...questions, { text: 'Нове запитання', options: ['Так', 'Ні'], correct: 0 }])}>{t("Додати запитання")}</Button>
  </div>;
}

function BlockInspector({ block, blocks, update, remove, notify, close }) {
  function patchButton(id, patch) {
    update({ buttons: block.buttons.map(button => button.id === id ? { ...button, ...patch } : button) });
  }
  return <>
    <div className="inspector-heading">
      <div>{block && <span className="eyebrow">{t(blockTypes[block.type])}</span>}<h2>{t("Редагування блоку")}</h2></div>
      <div className="row-actions">
        {block && block.type !== 'start' && <IconButton icon={Trash2} label={t("Видалити блок")} onClick={remove} />}
        <IconButton icon={X} label={t("Закрити редактор блоку")} onClick={close} />
      </div>
    </div>
    {!block ? <Empty title={t("Оберіть блок")} description={t("Натисніть блок на полотні, щоб редагувати його.")} /> : <div className="inspector-body">
      <Field label={t("Назва блоку")}><input value={block.title} onChange={e => update({ title: e.target.value })} /></Field>
      <Field label={t("Повідомлення")} help={t("Посилання у тексті має формат [назва](https://example.com).")}><textarea rows={4} value={block.text} onChange={e => update({ text: e.target.value })} /></Field>
      <MediaField value={attachments(block)} onChange={assets => update({ assets })} notify={notify} />
      {block.type !== 'start' && <Field label={t("Команда Telegram")} help={t("Наприклад, /bonus.")}><input value={block.command} onChange={e => update({ command: e.target.value })} /></Field>}
      {block.type === 'quiz' && <QuestionFields questions={block.questions} onChange={questions => update({ questions })} notify={notify} />}
      {block.type === 'trivia' && <Field label={t("Правильні відповіді")} help={t("Варіанти можна розділити комами.")}><input value={block.answer} onChange={e => update({ answer: e.target.value })} /></Field>}
      {['quiz','trivia'].includes(block.type) && <>
        <Field label={t("Після правильної відповіді")}><textarea rows={2} value={block.success} onChange={e => update({ success: e.target.value })} /></Field>
        <Field label={t("Після помилки")}><textarea rows={2} value={block.failure} onChange={e => update({ failure: e.target.value })} /></Field>
        <Field label={t("Перехід після успіху")}><select value={block.successTarget || ''} onChange={e => update({ successTarget: e.target.value })}>
          <option value="">{t("Залишитися в блоці")}</option><option value={loyaltyTarget}>{t("Винагороди за лояльність")}</option>
          {blocks.filter(b => b.id !== block.id).map(b => <option value={b.id} key={b.id}>{b.title}</option>)}
        </select></Field>
        <a className="button secondary" href="#quizzes">{t("Результати та ваучери")}</a>
        <label className="checkbox"><input type="checkbox" checked={block.returnToStart} onChange={e => update({ returnToStart: e.target.checked })} /> {t("Показати кнопку повернення на старт")}</label>
      </>}
      <div className="inspector-section"><h3>{t("Кнопки та переходи")}</h3></div>
      {block.buttons.map((button, index) => <fieldset className="question" key={button.id}>
        <legend>{t("Кнопка")} {index + 1}</legend>
        <div className="inline-input"><input aria-label={t("Текст кнопки ") + (index + 1)} value={button.label} onChange={e => patchButton(button.id, { label: e.target.value })} />
          <IconButton icon={Trash2} label={t("Видалити кнопку")} onClick={() => update({ buttons: block.buttons.filter(b => b.id !== button.id) })} /></div>
        <Field label={t("Дія")}><select value={button.url || button.target === 'url' ? 'url' : button.target} onChange={e => patchButton(button.id, { target: e.target.value, url: '' })}>
          <option value="">{t("Оберіть перехід")}</option><option value="url">{t("Відкрити посилання")}</option>
          <option value={loyaltyTarget}>{t("Винагороди за лояльність")}</option>
          {blocks.filter(b => b.id !== block.id).map(b => <option value={b.id} key={b.id}>{b.title}</option>)}
        </select></Field>
        {(button.url || button.target === 'url') && <Field label={t("Посилання")}><input type="url" placeholder="https://example.com" value={button.url} onChange={e => patchButton(button.id, { url: e.target.value })} /></Field>}
      </fieldset>)}
      <Button icon={Plus} onClick={() => update({ buttons: [...block.buttons, { id: uid(), label: 'Нова кнопка', target: '', url: '' }] })}>{t("Додати кнопку")}</Button>
    </div>}
  </>;
}

export function TestChat({ bot, close, record, log, rewards, start = '', label = t("Чернетка") }) {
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

  function enter(target, text, { via, source, back = false } = {}) {
    const next = target === loyaltyTarget ? loyaltyBlock : bot.blocks.find(value => value.id === target);
    if (!next) return;
    if (source) {
      sessionId.current = uid();
      sessionSource.current = source;
      setVisited([]);
    } else setVisited(previous => back ? previous.slice(0, -1) : [...previous, block.id]);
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
      messages.push({ role: 'bot', text: (success ? block.success : block.failure) + (code ? t("\nВаучер: ") + code : '') });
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
        enter(target.loyalty ? loyaltyTarget : target.block.id, text, { source: target.source });
        return;
      }
      if (text === '/loyalty') { enter(loyaltyTarget, text); return; }
      const command = bot.blocks.find(b => b.command.trim().replace(/^\//, '').toLowerCase() === text.slice(1).toLowerCase());
      if (command) { enter(command.id, text); return; }
    }
    let response = t("Оберіть кнопку або введіть /start.");
    if (block.type === 'trivia' && !completed) {
      const allowed = block.answer.split(',').map(a => a.trim().toLocaleLowerCase('uk')).filter(Boolean);
      const success = allowed.includes(text.toLocaleLowerCase('uk'));
      const code = record(block, success, success ? 100 : 0, [{ question: block.text, answer: text, correct: success }], Date.now() - startedAt.current);
      response = (success ? block.success : block.failure) + (code ? t("\nВаучер: ") + code : '');
      if (success) setCompleted(true);
      log?.(sessionId.current, [{ type: 'answer', blockId: block.id }], sessionSource.current);
    }
    setHistory(items => [...items, { role: 'me', text }, { role: 'bot', text: response }]);
  }
  return <Modal title={t("Тестовий чат")} detail={bot.name + ' · ' + label} close={close}>
    <div className="chat"><div className="chat-history" ref={scroller} role="log" aria-label={t("Повідомлення чату")}>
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
          : <Button key={button.id} disabled={!button.target || button.target === 'url'} onClick={() => enter(button.target, button.label, { via: button })}>{button.label}</Button>)}
        {visited.length > 0 && <Button onClick={() => enter(visited.at(-1), t("Назад"), { back: true })}>{t("Назад")}</Button>}
        {completed && block.successTarget && (block.type === 'trivia' || correct === block.questions.length) &&
          <Button onClick={() => enter(block.successTarget, t("Продовжити"))}>{t("Продовжити")}</Button>}
        {completed && block.returnToStart && <Button onClick={() => enter(startTarget('', bot.blocks).block.id, '/start', { source: sources[0] })} icon={RotateCcw}>{t("На старт")}</Button>}
      </div>
      <form className="chat-input" onSubmit={send}><input aria-label={t("Повідомлення")} placeholder={t("Написати повідомлення")} value={input} onChange={e => setInput(e.target.value)} />
        <Button type="submit" variant="primary" icon={Send}>{t("Надіслати")}</Button></form>
    </div>
  </Modal>;
}

export default function Builder({ bot, bots, setBot, update, publish, notify, record, log, rewards, navigation }) {
  const [selected, setSelected] = useState(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [preview, setPreview] = useState('');
  const [previewOptions, setPreviewOptions] = useState(false);
  const [source, setSource] = useState(sources[0]);
  const [startBlock, setStartBlock] = useState('');
  const [versions, setVersions] = useState(false);
  const [deleteBlock, setDeleteBlock] = useState(false);
  const [add, setAdd] = useState(null);
  const [layoutPreview, setLayoutPreview] = useState(() => suggestCompactLayout(bot?.blocks || []));
  const [previousLayout, setPreviousLayout] = useState(null);
  const [layoutVersion, setLayoutVersion] = useState(0);
  if (!bot) return <><PageHeader title={t("Конструктор")} /><Empty title={t("Створіть бота, щоб додати сценарій")} /></>;
  const blocks = bot.blocks;
  const selectedBlock = blocks.find(block => block.id === selected) || blocks.find(block => block.type === 'start') || blocks[0];

  function edit(id, patch) { update(bot.id, { blocks: blocks.map(block => block.id === id ? { ...block, ...patch } : block) }); }
  const withLayout = layout => blocks.map(block => layout.has(block.id) ? { ...block, ...layout.get(block.id) } : block);
  function moveBlock(id, position) {
    if (layoutPreview) setLayoutPreview(current => new Map(current).set(id, position));
    else edit(id, position);
  }
  function changeLayout(action) {
    if (action === 'preview') setLayoutPreview(arrangeBlocks(blocks));
    if (action === 'apply') {
      setPreviousLayout(new Map(blocks.map(({ id, x, y }) => [id, { x, y }])));
      update(bot.id, { blocks: withLayout(layoutPreview) });
      setLayoutPreview(null);
      notify("Розташування збережено");
      return;
    }
    if (action === 'cancel') setLayoutPreview(null);
    if (action === 'restore') {
      update(bot.id, { blocks: withLayout(previousLayout) });
      setPreviousLayout(null);
      notify("Попереднє розташування відновлено");
    }
    setLayoutVersion(version => version + 1);
  }
  function insert(type) {
    const anchor = layoutPreview?.get(selectedBlock?.id);
    const position = anchor ? moveNode(selectedBlock, add.x - anchor.x, add.y - anchor.y) : add;
    const next = newBlock(type, position);
    if (layoutPreview) setLayoutPreview(current => new Map(current).set(next.id, add));
    update(bot.id, { blocks: [...blocks, next] });
    setSelected(next.id);
    setInspectorOpen(true);
    setAdd(null);
  }
  const changed = JSON.stringify(bot.blocks) !== JSON.stringify(bot.published);
  const previewBlocks = preview === 'published' ? bot.published : bot.blocks;
  const publishedTarget = startBlock === loyaltyTarget || bot.published.some(block => block.id === startBlock) ? startBlock : '';
  const param = source + ':' + (preview === 'published' ? publishedTarget : startBlock);
  const linked = window.location.origin + '/#preview/' + bot.id + '?' + new URLSearchParams({ start: source + ':' + publishedTarget });
  return <>
    <FlowCanvas blocks={layoutPreview ? withLayout(layoutPreview) : blocks}
      selected={selectedBlock?.id} select={setSelected} move={moveBlock} add={setAdd}
      layoutPreview={Boolean(layoutPreview)} canRestoreLayout={Boolean(previousLayout)}
      layoutVersion={layoutVersion} changeLayout={changeLayout}
      identity={<>
        {navigation}
        <h1 className="sr-only">{t("Конструктор")}</h1>
        <BotSelect bots={bots} value={bot.id} onChange={setBot} />
        <span className="builder-status">
          <Status value={bot.status} />
          <small>{changed ? t("Зміни в чернетці") : t("Версія ") + bot.revision}</small>
        </span>
      </>}
      actions={<>
        <IconButton icon={History} label={t("Версії")} onClick={() => setVersions(true)} />
        <IconButton icon={Play} label={t("Тестовий чат")} onClick={() => setPreviewOptions(true)} />
        <Button className="builder-publish" variant="primary" icon={Rocket} aria-label={t("Опублікувати")} title={t("Опублікувати")}
          onClick={() => publish(bot.id)}><span>{t("Опублікувати")}</span></Button>
      </>}
      inspectorOpen={inspectorOpen} setInspectorOpen={setInspectorOpen}
      renderInspector={close => <BlockInspector block={selectedBlock} blocks={blocks} update={patch => edit(selectedBlock.id, patch)}
        remove={() => setDeleteBlock(true)} notify={notify} close={close} />} />
    {add && <Modal title={t("Додати блок")} close={() => setAdd(null)}>
      <div className="choice-list">{['message','quiz','trivia'].map(type => { const Icon = blockIcons[type]; return <button type="button" key={type} onClick={() => insert(type)}><span className="metric-icon tone-blue"><Icon size={19} /></span><strong>{t(blockTypes[type])}</strong><ArrowRight size={17} /></button>; })}</div>
    </Modal>}
    {previewOptions && <Modal title={t("Запустити тестовий чат")} close={() => setPreviewOptions(false)}>
      <div className="dialog-content stack tight">
        <Field label={t("Джерело аудиторії")}><select value={source} onChange={e => setSource(e.target.value)}>{sources.map(value => <option key={value} value={value}>{t(value)}</option>)}</select></Field>
        <Field label={t("Блок для першого повідомлення")}><select value={startBlock} onChange={e => setStartBlock(e.target.value)}>
          <option value="">{t("Стартовий блок")}</option><option value={loyaltyTarget}>{t("Винагороди за лояльність")}</option>
          {bot.blocks.map(value => <option key={value.id} value={value.id}>{value.title}</option>)}</select></Field>
        {bot.published.length > 0 && startBlock && !publishedTarget && <p className="muted">{t("У публікації цей блок ще відсутній. Посилання відкриє стартовий блок.")}</p>}
        {bot.published.length > 0 && <Field label={t("Локальне посилання на опубліковану версію")}><input value={linked} readOnly /></Field>}
      </div>
      <div className="dialog-actions">
        {bot.published.length > 0 && <Button icon={Copy} onClick={async () => {
          try { await navigator.clipboard.writeText(linked); notify("Посилання скопійовано"); } catch { notify("Скопіюйте адресу з поля."); }
        }}>{t("Копіювати")}</Button>}
        <Button disabled={!bot.published.length} onClick={() => { setPreviewOptions(false); setPreview('published'); }}>{t("Опублікована")}</Button>
        <Button variant="primary" onClick={() => { setPreviewOptions(false); setPreview('draft'); }}>{t("Чернетка")}</Button>
      </div>
    </Modal>}
    {preview && <TestChat bot={{ ...bot, blocks: previewBlocks }} close={() => setPreview('')} start={param} rewards={rewards} label={preview === 'published' ? t("Опублікована версія") : t("Чернетка")}
      log={(...args) => log(bot.id, ...args)} record={(...args) => record(bot.id, ...args)} />}
    {versions && <Modal title={t("Опубліковані версії")} detail={t("Відновлену чернетку можна переглянути та опублікувати окремою версією.")} close={() => setVersions(false)}>
      <div className="dialog-content stack tight">
        {!bot.versions?.length && <Empty title={t("Ще немає публікацій")} />}
        {[...(bot.versions || [])].reverse().map(version => <div className="version-row" key={version.revision}><div>
          <strong>{t("Версія")} {version.revision}</strong><small>{date(version.when)} · {t("Кількість блоків: {count}", { count: version.blocks.length })}</small></div>
          <Button icon={RotateCcw} onClick={() => {
            update(bot.id, { blocks: structuredClone(version.blocks) });
            setLayoutPreview(null);
            setLayoutVersion(value => value + 1);
            setVersions(false);
            notify("Версію відкрито як чернетку");
          }}>{t("Відновити в чернетку")}</Button></div>)}
      </div>
    </Modal>}
    {deleteBlock && <Confirm close={() => setDeleteBlock(false)} title={t("Видалити блок?")} text={selectedBlock.title} onConfirm={() => {
      update(bot.id, { blocks: blocks.filter(b => b.id !== selectedBlock.id).map(b => ({
        ...b, successTarget: b.successTarget === selectedBlock.id ? '' : b.successTarget,
        buttons: b.buttons.map(button => button.target === selectedBlock.id ? { ...button, target: '' } : button),
      })) });
      setSelected(null);
    }} />}
  </>;
}
