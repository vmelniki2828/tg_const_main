import { t } from './i18n.js';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Copy, History, Link2, Play, Plus, Rocket, RotateCcw, Send, Trash2, X } from 'lucide-react';
import { blockTypes, date, newBlock, sources, uid } from './data';
import { loyaltyTarget, startTarget, webUrl } from './domain';
import { Attachment, MediaField } from './Media';
import { BotSelect, Button, Confirm, Empty, Field, IconButton, Modal, PageHeader, Status } from './ui';
import FlowCanvas, { blockIcons } from './FlowCanvas';
import QuestionFields from './QuestionFields';
import MessageField, { RenderMessage } from './MessageField';
import { messagePlainText } from './message-format.js';
import { arrangeBlocks, suggestCompactLayout } from './arrange-flow';
import { attachmentsOf as attachments } from './flow-content';
import { moveNode } from './flow-geometry';

const loyaltyBlock = { id: loyaltyTarget, type: 'message', title: 'Винагороди за лояльність', questions: [], buttons: [] };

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
      <MessageField label={t('Повідомлення')} rows={4} value={block.text} formatted={block.textFormatted}
        help={t('Посилання у тексті має формат [назва](https://example.com).')}
        onChange={(text, textFormatted) => update({ text, textFormatted })} />
      <MediaField value={attachments(block)} onChange={assets => update({ assets })} notify={notify} />
      {block.type !== 'start' && <Field label={t("Команда Telegram")} help={t("Наприклад, /bonus.")}><input value={block.command} onChange={e => update({ command: e.target.value })} /></Field>}
      {block.type === 'quiz' && <QuestionFields questions={block.questions} onChange={questions => update({ questions })} notify={notify} />}
      {block.type === 'trivia' && <Field label={t("Правильні відповіді")} help={t("Варіанти можна розділити комами.")}><input value={block.answer} onChange={e => update({ answer: e.target.value })} /></Field>}
      {['quiz','trivia'].includes(block.type) && <>
        <MessageField label={t('Після правильної відповіді')} rows={2} value={block.success} formatted={block.successFormatted}
          onChange={(success, successFormatted) => update({ success, successFormatted })} />
        <MessageField label={t('Після помилки')} rows={2} value={block.failure} formatted={block.failureFormatted}
          onChange={(failure, failureFormatted) => update({ failure, failureFormatted })} />
        <Field label={t("Перехід після успіху")}><select value={block.successTarget || ''} onChange={e => update({ successTarget: e.target.value })}>
          <option value="">{t("Залишитися в блоці")}</option><option value={loyaltyTarget}>{t("Винагороди за лояльність")}</option>
          {blocks.filter(b => b.id !== block.id).map(b => <option value={b.id} key={b.id}>{b.title}</option>)}
        </select></Field>
        <a className="button secondary" href="#quizzes">{t("Результати та ваучери")}</a>
        <label className="checkbox"><input type="checkbox" checked={block.returnToStart} onChange={e => update({ returnToStart: e.target.checked })} /> {t("Показати кнопку повернення на старт")}</label>
      </>}
      <div className="inspector-section"><h3>{t("Кнопки та переходи")}</h3></div>
      <Field label={t('Розташування кнопок')} help={t('Кнопки з посиланнями відображаються під повідомленням.')}>
        <select value={block.keyboardMode || 'reply'} onChange={event => update({ keyboardMode: event.target.value })}>
          <option value="inline">{t('Під повідомленням (Inline)')}</option>
          <option value="reply">{t('Клавіатура біля поля вводу')}</option>
        </select>
      </Field>
      <Field label={t('Кнопок у рядку')}>
        <select value={block.keyboardColumns || 2} onChange={event => update({ keyboardColumns: Number(event.target.value) })}>
          {[1, 2, 3].map(columns => <option key={columns} value={columns}>{columns}</option>)}
        </select>
      </Field>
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
    const messages = [{ role: 'bot', text: node.id === loyaltyTarget ? rewards(bot.id) : node.text,
      formatted: node.textFormatted, assets: attachments(node) }];
    if (node.type === 'quiz' && node.questions.length) {
      const question = node.questions[0];
      if (!node.text && !attachments(node).length) messages.pop();
      messages.push({ role: 'bot', text: question.text, formatted: question.formatted, assets: attachments(question) });
    }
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
    const nextAnswers = [...answers, { question: messagePlainText(question.text, question.formatted), answer: question.options[index], correct: isCorrect }];
    setAnswers(nextAnswers);
    const nextQuestion = block.questions[questionIndex + 1];
    setCorrect(points);
    const messages = [{ role: 'me', text: question.options[index] }];
    log?.(sessionId.current, [{ type: 'answer', blockId: block.id }], sessionSource.current);
    if (nextQuestion) {
      setQuestionIndex(questionIndex + 1);
      messages.push({ role: 'bot', text: nextQuestion.text, formatted: nextQuestion.formatted, assets: attachments(nextQuestion) });
    } else {
      const success = points === block.questions.length;
      const code = record(block, success, Math.round(points / block.questions.length * 100), nextAnswers, Date.now() - startedAt.current);
      messages.push({ role: 'bot', text: success ? block.success : block.failure,
        formatted: success ? block.successFormatted : block.failureFormatted, code });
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
    let response = { role: 'bot', text: t("Оберіть кнопку або введіть /start.") };
    if (block.type === 'trivia' && !completed) {
      const allowed = block.answer.split(',').map(a => a.trim().toLocaleLowerCase('uk')).filter(Boolean);
      const success = allowed.includes(text.toLocaleLowerCase('uk'));
      const answer = { question: messagePlainText(block.text, block.textFormatted), answer: text, correct: success };
      const code = record(block, success, success ? 100 : 0, [answer], Date.now() - startedAt.current);
      response = { role: 'bot', text: success ? block.success : block.failure,
        formatted: success ? block.successFormatted : block.failureFormatted, code };
      if (success) setCompleted(true);
      log?.(sessionId.current, [{ type: 'answer', blockId: block.id }], sessionSource.current);
    }
    setHistory(items => [...items, { role: 'me', text }, response]);
  }
  const inlineMode = block.keyboardMode === 'inline';
  const columns = [1, 2, 3].includes(block.keyboardColumns) ? block.keyboardColumns : 2;
  const inline = [], keyboard = [];
  const choices = inlineMode ? inline : keyboard;
  const trackClick = (buttonId, buttonTitle) => log?.(sessionId.current,
    [{ type: 'click', blockId: block.id, buttonId, buttonTitle }], sessionSource.current);
  if (block.type === 'quiz' && !completed && question) {
    choices.push(...question.options.map((option, index) => <Button key={'answer-' + index} onClick={() => answer(index)}>{option}</Button>));
  }
  for (const button of block.buttons) {
    const url = button.target === 'url' && webUrl(button.url);
    if (url) inline.push(<a className="button secondary" href={url} target="_blank" rel="noreferrer" key={button.id}
      onClick={() => trackClick(button.id, button.label)}><Link2 size={15} />{button.label}</a>);
    else choices.push(<Button key={button.id} disabled={!button.target || button.target === 'url'}
      onClick={() => enter(button.target, button.label, { via: button })}>{button.label}</Button>);
  }
  if (visited.length) choices.push(<Button key="back" onClick={() => enter(visited.at(-1), t('Назад'), { back: true })}>{t('Назад')}</Button>);
  if (completed && block.successTarget && (block.type === 'trivia' || correct === block.questions.length)) {
    choices.push(<Button key="continue" onClick={() => enter(block.successTarget, t('Продовжити'))}>{t('Продовжити')}</Button>);
  }
  if (completed && block.returnToStart) choices.push(<Button key="start" icon={RotateCcw}
    onClick={() => enter(startTarget('', bot.blocks).block.id, '/start', { source: sources[0] })}>{t('На старт')}</Button>);

  function chatButtons(buttons, mode) {
    if (!buttons.length) return null;
    const label = t(mode === 'inline' ? 'Під повідомленням (Inline)' : 'Клавіатура біля поля вводу');
    return <div className={'chat-buttons chat-buttons-' + mode} role="group" aria-label={label}
      style={{ '--chat-columns': Math.min(columns, buttons.length) }}>{buttons}</div>;
  }

  return <Modal title={t("Тестовий чат")} detail={bot.name + ' · ' + label} close={close}>
    <div className="chat"><div className="chat-history" ref={scroller} role="log" aria-label={t("Повідомлення чату")}>
      {history.map((message, index) => <div className={'chat-entry ' + message.role} key={index}>
        <div className={'chat-message ' + message.role}>
          {message.assets?.map((asset, i) => <Attachment key={asset.id || i} asset={asset} />)}
          {message.role === 'bot' ? <RenderMessage text={message.text} formatted={message.formatted}
            onLink={label => trackClick('text:' + block.id + ':' + label, label)} /> : message.text}
          {message.code && <>{t("\nВаучер: ")}<code>{message.code}</code></>}
        </div>
        {index === history.length - 1 && chatButtons(inline, 'inline')}
      </div>)}
    </div>
      {chatButtons(keyboard, 'reply')}
      <form className="chat-input" onSubmit={send}><input aria-label={t("Повідомлення")} placeholder={t("Написати повідомлення")} value={input} onChange={e => setInput(e.target.value)} />
        <Button type="submit" variant="primary" icon={Send}>{t("Надіслати")}</Button></form>
    </div>
  </Modal>;
}

export default function Builder({ bot, bots, setBot, update, publish, notify, record, log, rewards, navigation, focusBlock }) {
  const initialBlock = bot?.blocks.find(block => block.id === focusBlock);
  const [selected, setSelected] = useState(initialBlock?.id ?? null);
  const [inspectorOpen, setInspectorOpen] = useState(Boolean(initialBlock));
  const [preview, setPreview] = useState('');
  const [previewOptions, setPreviewOptions] = useState(false);
  const [source, setSource] = useState(sources[0]);
  const [startBlock, setStartBlock] = useState(initialBlock?.id ?? '');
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
