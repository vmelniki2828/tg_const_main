import { t } from './i18n.js';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Archive, ArrowRight, Copy, History, Keyboard, ListChecks, Play, Rocket, RotateCcw, Send, Trash2, X } from 'lucide-react';
import { blockTypes, date, newBlock, number, sources, uid } from './data';
import { loyaltyTarget, startTarget } from './domain';
import { Attachment, MediaField } from './Media';
import { BotSelect, Button, Confirm, Empty, Field, IconButton, Modal, PageHeader, Status } from './ui';
import FlowCanvas, { blockIcons } from './FlowCanvas';
import BlockArchive from './BlockArchive';
import QuestionFields from './QuestionFields';
import MessageField, { RenderMessage } from './MessageField';
import KeyboardFields, { ScenarioTargetOptions } from './KeyboardFields';
import { ChatButton, ChatKeyboard } from './ChatKeyboard';
import { buttonAction, buttonPlacement, keyboardColumns } from './telegram-keyboard.js';
import { messagePlainText } from './message-format.js';
import { resultMessage } from './bot-copy.js';
import { requestFlowWork } from './flow-worker-client';
import { attachmentsOf as attachments } from './flow-content';
import { moveNode } from './flow-geometry';
import { activeScenario, canArchiveBlock } from './campaign-archive.js';
import { reachableScenario } from './flow-links.js';

const loyaltyBlock = { id: loyaltyTarget, type: 'message', title: 'Винагороди за лояльність', questions: [], buttons: [] };

function InspectorSection({ title, tone, children }) {
  const heading = useId();
  return <section className="inspector-section" data-tone={tone} aria-labelledby={heading}>
    <h3 id={heading}>{t(title)}</h3>
    <div className="inspector-section-fields">{children}</div>
  </section>;
}

function BlockInspector({ block, blocks, bot, update, archive, remove, notify, close, resultsHref }) {
  return <>
    <div className="inspector-heading">
      <div>{block && <span className="eyebrow">{t(blockTypes[block.type])}</span>}<h2>{t("Редагування блоку")}</h2></div>
      <div className="row-actions">
        {canArchiveBlock(block) && <IconButton icon={Archive} label={t('Архівувати блок')} onClick={archive} />}
        {block && block.type !== 'start' && <IconButton icon={Trash2} label={t("Видалити блок")} onClick={remove} />}
        <IconButton icon={X} label={t("Закрити редактор блоку")} onClick={close} />
      </div>
    </div>
    {!block ? <Empty title={t("Оберіть блок")} description={t("Натисніть блок на полотні, щоб редагувати його.")} /> : <div className="inspector-body">
      <InspectorSection title="Вміст блоку" tone="content">
        <Field label={t("Назва блоку")}><input value={block.title} onChange={e => update({ title: e.target.value })} /></Field>
        <MessageField label={t('Повідомлення')} rows={4} value={block.text} formatted={block.textFormatted}
          help={t('Посилання у тексті має формат [назва](https://example.com).')}
          onChange={(text, textFormatted) => update({ text, textFormatted })} />
        <MediaField value={attachments(block)} onChange={assets => update({ assets })} notify={notify} />
        {block.type !== 'start' && <>
          <Field label={t("Команда Telegram")} help={t("Наприклад, /bonus.")}><input value={block.command} onChange={e => update({ command: e.target.value })} /></Field>
          <label className="checkbox"><input type="checkbox" checked={Boolean(block.directEntry)}
            onChange={event => update({ directEntry: event.target.checked })} /> {t('Доступ за прямим посиланням')}</label>
        </>}
      </InspectorSection>
      {block.type === 'quiz' && <InspectorSection title="Запитання квізу" tone="questions">
        <QuestionFields questions={block.questions} onChange={questions => update({ questions })} notify={notify} />
      </InspectorSection>}
      {['quiz','trivia'].includes(block.type) && <InspectorSection title="Результати та переходи" tone="results">
        {block.type === 'trivia' && <Field label={t("Правильні відповіді")} help={t("Варіанти можна розділити комами.")}><input value={block.answer} onChange={e => update({ answer: e.target.value })} /></Field>}
        <MessageField label={t('Після правильної відповіді')} rows={2} value={block.success} formatted={block.successFormatted}
          onChange={(success, successFormatted) => update({ success, successFormatted })} />
        <MessageField label={t('Після помилки')} rows={2} value={block.failure} formatted={block.failureFormatted}
          onChange={(failure, failureFormatted) => update({ failure, failureFormatted })} />
        <Field label={t("Перехід після успіху")}><select value={block.successTarget || ''} onChange={e => update({ successTarget: e.target.value })}>
          <option value="">{t("Залишитися в блоці")}</option>
          <ScenarioTargetOptions blocks={blocks} bot={bot} source={block.id} value={block.successTarget} />
        </select></Field>
        <a className="button secondary" href={resultsHref?.(block) ?? '#quizzes'}>{t("Результати та ваучери")}</a>
        <label className="checkbox"><input type="checkbox" checked={block.returnToStart} onChange={e => update({ returnToStart: e.target.checked })} /> {t("Показати кнопку повернення на старт")}</label>
      </InspectorSection>}
      <InspectorSection title="Кнопки та переходи" tone="buttons">
        <KeyboardFields key={block.id} block={block} blocks={blocks} bot={bot} update={update} />
      </InspectorSection>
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
  const [keyboardHidden, setKeyboardHidden] = useState(false);
  const [chatStatus, setChatStatus] = useState('');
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

  function enter(target, text, { via, source, back = false, inline = false } = {}) {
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
    setKeyboardHidden(false);
    setChatStatus('');
    startedAt.current = Date.now();
    const messages = inline ? chatMessages(next) : [{ role: 'me', text }, ...chatMessages(next)];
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
      messages.push({ role: 'bot', text: resultMessage('quiz', success ? 'success' : 'failure', success ? block.success : block.failure),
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
    let response = { role: 'bot', text: 'Выберите кнопку или отправьте /start.' };
    if (block.type === 'trivia' && !completed) {
      const allowed = block.answer.split(',').map(a => a.trim().toLocaleLowerCase('uk')).filter(Boolean);
      const success = allowed.includes(text.toLocaleLowerCase('uk'));
      const answer = { question: messagePlainText(block.text, block.textFormatted), answer: text, correct: success };
      const code = record(block, success, success ? 100 : 0, [answer], Date.now() - startedAt.current);
      response = { role: 'bot', text: resultMessage('trivia', success ? 'success' : 'failure', success ? block.success : block.failure),
        formatted: success ? block.successFormatted : block.failureFormatted, code };
      if (success) setCompleted(true);
      log?.(sessionId.current, [{ type: 'answer', blockId: block.id }], sessionSource.current);
    }
    setHistory(items => [...items, { role: 'me', text }, response]);
  }
  const reply = block.replyKeyboard || {};
  const inline = [], keyboard = [];
  const choices = (block.systemKeyboardMode ?? block.keyboardMode) === 'inline' ? inline : keyboard;
  const trackClick = (buttonId, buttonTitle) => log?.(sessionId.current,
    [{ type: 'click', blockId: block.id, buttonId, buttonTitle }], sessionSource.current);
  async function clickButton(button, placement) {
    const action = buttonAction(button);
    if (action === 'transition') {
      enter(button.target, button.label, { via: button, inline: placement === 'inline' });
      return;
    }
    trackClick(button.id, button.label);
    if (placement === 'reply' && reply.one_time_keyboard) setKeyboardHidden(true);
    if (action === 'copy_text') {
      try {
        await navigator.clipboard.writeText(button.value || '');
        setChatStatus(t('Текст скопійовано'));
      } catch { setChatStatus(t('Не вдалося скопіювати текст.')); }
    } else if (action === 'switch_inline_query_current_chat') {
      const handle = bot.handle?.replace(/^@/, '');
      if (handle) setInput('@' + handle + (button.query ? ' ' + button.query : ''));
      else setChatStatus(t('Для Inline-запиту потрібне ім’я бота.'));
    } else if (action.startsWith('switch_inline_query')) {
      setChatStatus(t('Вибір чату для Inline-запиту відкривається в Telegram.'));
    }
  }
  if (block.type === 'quiz' && !completed && question) {
    choices.push(...question.options.map((option, index) => <Button key={'answer-' + index} onClick={() => answer(index)}>{option}</Button>));
  }
  for (const button of block.buttons) {
    const placement = buttonPlacement(button, block);
    const group = placement === 'inline' ? inline : keyboard;
    group.push(<ChatButton key={button.id} button={button} click={() => clickButton(button, placement)} />);
  }
  if (visited.length) choices.push(<Button key="back" onClick={() => enter(visited.at(-1), 'Назад', { back: true })}>Назад</Button>);
  if (completed && block.successTarget && (block.type === 'trivia' || correct === block.questions.length)) {
    choices.push(<Button key="continue" onClick={() => enter(block.successTarget, 'Продолжить')}>Продолжить</Button>);
  }
  if (completed && block.returnToStart) choices.push(<Button key="start" icon={RotateCcw}
    onClick={() => enter(startTarget('', bot.blocks).block.id, '/start', { source: sources[0] })}>На старт</Button>);

  const showKeyboard = Boolean(keyboard.length && !keyboardHidden);

  return <Modal title={t("Тестовий чат")} detail={bot.name + ' · ' + label} close={close}>
    <div className="chat"><div className="chat-history" ref={scroller} role="log" aria-label={t("Повідомлення чату")}>
      {history.map((message, index) => <div className={'chat-entry ' + message.role} key={index}>
        <div className={'chat-message ' + message.role}>
          {message.assets?.map((asset, i) => <Attachment key={asset.id || i} asset={asset} />)}
          {message.role === 'bot' ? <RenderMessage text={message.text} formatted={message.formatted}
            onLink={label => trackClick('text:' + block.id + ':' + label, label)} /> : message.text}
          {message.code && <>{'\nВаучер: '}<code>{message.code}</code></>}
        </div>
        {index === history.length - 1 && <ChatKeyboard buttons={inline} mode="inline" columns={keyboardColumns(block, 'inline')} />}
      </div>)}
    </div>
      {showKeyboard && <ChatKeyboard buttons={keyboard} mode="reply" columns={keyboardColumns(block, 'reply')} compact={reply.resize_keyboard} />}
      {chatStatus && <p className="chat-status" role="status">{chatStatus}</p>}
      <form className="chat-input" onSubmit={send}>
        {keyboard.length > 0 && (!reply.is_persistent || keyboardHidden) && <IconButton icon={Keyboard} label={t('Клавіатура')}
          aria-pressed={showKeyboard} onClick={() => setKeyboardHidden(value => !value)} />}
        <input aria-label={t("Повідомлення")} placeholder={(showKeyboard && reply.input_field_placeholder) || t("Написати повідомлення")} value={input} onChange={e => setInput(e.target.value)} />
        <Button type="submit" variant="primary" icon={Send}>{t("Надіслати")}</Button></form>
    </div>
  </Modal>;
}

export default function Builder({
  bot, bots, setBot, update, publish, setBlockArchive, deleteDraftBlocks, notify, record, log, rewards, navigation, focusBlock, resultsHref,
}) {
  const draft = bot?.blocks;
  const published = bot?.published;
  const archive = bot?.archivedCampaigns;
  const legacyDirectIds = bot?.legacyDirectIds;
  const blocks = useMemo(() => activeScenario(draft ?? [], archive), [draft, archive]);
  const publishedBlocks = useMemo(() => legacyDirectIds ? published : activeScenario(published ?? [], archive),
    [published, archive, legacyDirectIds]);
  const publishable = useMemo(() => reachableScenario(blocks, bot?.handle), [blocks, bot?.handle]);
  const initialBlock = blocks.find(block => block.id === focusBlock);
  const [selected, setSelected] = useState(initialBlock?.id ?? null);
  const [inspectorOpen, setInspectorOpen] = useState(Boolean(initialBlock));
  const [preview, setPreview] = useState('');
  const [previewOptions, setPreviewOptions] = useState(false);
  const [source, setSource] = useState(sources[0]);
  const [startBlock, setStartBlock] = useState(initialBlock?.id ?? '');
  const [versions, setVersions] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [bulkIds, setBulkIds] = useState(null);
  const [deleteRequest, setDeleteRequest] = useState(null);
  const [publicationError, setPublicationError] = useState(null);
  const selectionToggle = useRef(null);
  const [add, setAdd] = useState(null);
  const [layoutPreview, setLayoutPreview] = useState(null);
  const [previousLayout, setPreviousLayout] = useState(null);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const initialLayout = useRef(blocks);
  const layoutJob = useRef(null);
  const displayed = useMemo(() => layoutPreview ? withLayout(blocks, layoutPreview) : blocks, [blocks, layoutPreview]);

  function requestLayout(task, items) {
    layoutJob.current?.();
    let active = true;
    const apply = layout => {
      if (!active || !layout) return;
      setLayoutPreview(layout);
      setLayoutVersion(version => version + 1);
    };
    const cancel = requestFlowWork(task, items, apply, () => {
      void import('./arrange-flow').then(module => {
        if (active) apply(task === 'suggest' ? module.suggestCompactLayout(items) : module.arrangeBlocks(items));
      }).catch(error => console.warn('Unable to arrange flow blocks', error));
    });
    layoutJob.current = () => { active = false; cancel(); };
  }

  useEffect(() => {
    if (initialLayout.current === blocks) requestLayout('suggest', blocks);
    return () => layoutJob.current?.();
  }, [blocks]);
  if (!bot) return <><PageHeader title={t("Конструктор")} /><Empty title={t("Створіть бота, щоб додати сценарій")} /></>;
  const selectedNode = blocks.find(block => block.id === selected) || blocks.find(block => block.type === 'start') || blocks[0];
  const selectedBlock = draft.find(block => block.id === selectedNode?.id);
  const chosen = bulkIds ? blocks.filter(block => bulkIds.has(block.id) && canArchiveBlock(block)) : [];

  async function publishDraft() {
    const { blockId } = await publish(bot.id);
    if (!blockId) {
      setPublicationError(null);
      return;
    }
    setSelected(blockId);
    setPublicationError(previous => ({ blockId, attempt: (previous?.attempt ?? 0) + 1 }));
  }

  function archiveSelected(closeInspector) {
    if (!setBlockArchive(bot.id, [selectedBlock], true)) return;
    if (startBlock === selectedBlock.id) setStartBlock('');
    setSelected(null);
    closeInspector();
  }

  function restoreArchived(block) {
    if (!setBlockArchive(bot.id, [block], false)) return false;
    setSelected(block.id);
    setInspectorOpen(true);
    return true;
  }

  function toggleSelection(ids, checked) {
    setBulkIds(current => {
      if (!current) return current;
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function leaveSelection(removed) {
    if (removed.some(block => block.id === startBlock)) setStartBlock('');
    if (removed.some(block => block.id === selectedBlock?.id)) {
      setSelected(null);
      setInspectorOpen(false);
    }
    setBulkIds(null);
    requestAnimationFrame(() => selectionToggle.current?.focus());
  }

  function archiveChosen() {
    if (chosen.length && setBlockArchive(bot.id, chosen, true)) leaveSelection(chosen);
  }

  function confirmDeletion() {
    const { blocks: removed, bulk } = deleteRequest;
    if (!deleteDraftBlocks(bot.id, removed, { keepButtons: !bulk })) return;
    if (bulk) {
      leaveSelection(removed);
      notify(t('Прибрано з чернетки блоків: {count}', { count: number(removed.length) }));
    } else setSelected(null);
  }

  const selection = bulkIds && {
    ids: new Set(chosen.map(block => block.id)),
    toggle: toggleSelection,
    clear: () => setBulkIds(new Set()),
    archive: archiveChosen,
    remove: () => { if (chosen.length) setDeleteRequest({ blocks: chosen, bulk: true }); },
  };

  function edit(id, patch) {
    update(bot.id, current => ({ blocks: current.blocks.map(block => block.id === id ? { ...block, ...patch } : block) }));
  }
  function withLayout(nodes, layout) {
    return nodes.map(block => layout.has(block.id) ? { ...block, ...layout.get(block.id) } : block);
  }
  function moveBlock(id, position) {
    if (layoutPreview) setLayoutPreview(current => new Map(current).set(id, position));
    else edit(id, position);
  }
  function changeLayout(action) {
    if (action === 'preview') {
      requestLayout('arrange', blocks);
      return;
    }
    if (action === 'apply') {
      setPreviousLayout(new Map(blocks.map(({ id, x, y }) => [id, { x, y }])));
      update(bot.id, { blocks: withLayout(draft, layoutPreview) });
      setLayoutPreview(null);
      notify("Розташування збережено");
      return;
    }
    if (action === 'cancel') setLayoutPreview(null);
    if (action === 'restore') {
      update(bot.id, { blocks: withLayout(draft, previousLayout) });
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
    update(bot.id, { blocks: [...draft, next] });
    setSelected(next.id);
    setInspectorOpen(true);
    setAdd(null);
  }
  const liveDirectIds = new Set(legacyDirectIds);
  const editablePublished = publishedBlocks.filter(block => !liveDirectIds.has(block.id));
  const activeIds = new Set(blocks.map(block => block.id));
  const changed = JSON.stringify(publishable) !== JSON.stringify(editablePublished) ||
    [...liveDirectIds].some(id => !activeIds.has(id));
  const previewBlocks = preview === 'published' ? publishedBlocks : blocks;
  const publishedTarget = startBlock === loyaltyTarget || publishedBlocks.some(block => block.id === startBlock) ? startBlock : '';
  const param = source + ':' + (preview === 'published' ? publishedTarget : startBlock);
  const linked = window.location.origin + import.meta.env.BASE_URL + '#preview/' + bot.id + '?' +
    new URLSearchParams({ start: source + ':' + publishedTarget });
  return <>
    <FlowCanvas blocks={displayed}
      selected={selectedBlock?.id} select={setSelected} move={moveBlock} add={setAdd}
      layoutPreview={Boolean(layoutPreview)} canRestoreLayout={Boolean(previousLayout)}
      layoutVersion={layoutVersion} changeLayout={changeLayout} selection={selection} publicationError={publicationError}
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
        <IconButton icon={ListChecks} label={t('Масове виділення')} aria-pressed={Boolean(selection)} ref={selectionToggle}
          onClick={() => setBulkIds(current => current ? null : new Set())} />
        {!selection && <>
          <IconButton icon={Archive} label={t('Архів блоків')} aria-haspopup="dialog" onClick={() => setArchiveOpen(true)} />
          <IconButton icon={History} label={t("Версії")} onClick={() => setVersions(true)} />
          <IconButton icon={Play} label={t("Тестовий чат")} onClick={() => setPreviewOptions(true)} />
          <Button className="builder-publish" variant="primary" icon={Rocket} aria-label={t("Опублікувати")} title={t("Опублікувати")}
            onClick={publishDraft}><span>{t("Опублікувати")}</span></Button>
        </>}
      </>}
      inspectorOpen={inspectorOpen} setInspectorOpen={setInspectorOpen}
      renderInspector={close => <BlockInspector block={selectedBlock} blocks={blocks} bot={bot} update={patch => edit(selectedBlock.id, patch)}
        archive={() => archiveSelected(close)} remove={() => setDeleteRequest({ blocks: [selectedBlock], bulk: false })}
        notify={notify} close={close} resultsHref={resultsHref} />} />
    {archiveOpen && <BlockArchive bot={bot} close={() => setArchiveOpen(false)} restore={restoreArchived} resultsHref={resultsHref} />}
    {add && <Modal title={t("Додати блок")} close={() => setAdd(null)}>
      <div className="choice-list">{['message','quiz','trivia'].map(type => { const Icon = blockIcons[type]; return <button type="button" key={type} onClick={() => insert(type)}><span className="metric-icon tone-blue"><Icon size={19} /></span><strong>{t(blockTypes[type])}</strong><ArrowRight size={17} /></button>; })}</div>
    </Modal>}
    {previewOptions && <Modal title={t("Запустити тестовий чат")} close={() => setPreviewOptions(false)}>
      <div className="dialog-content stack tight">
        <Field label={t("Джерело аудиторії")}><select value={source} onChange={e => setSource(e.target.value)}>{sources.map(value => <option key={value} value={value}>{t(value)}</option>)}</select></Field>
        <Field label={t("Блок для першого повідомлення")}><select value={startBlock} onChange={e => setStartBlock(e.target.value)}>
          <option value="">{t("Стартовий блок")}</option><option value={loyaltyTarget}>{t("Винагороди за лояльність")}</option>
          {blocks.map(value => <option key={value.id} value={value.id}>{value.title}</option>)}</select></Field>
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
    {deleteRequest && <Confirm close={() => setDeleteRequest(null)} onConfirm={confirmDeletion}
      title={t(deleteRequest.bulk ? 'Видалити вибрані блоки?' : 'Видалити блок?')}
      text={deleteRequest.bulk
        ? t('Вибрано блоків: {count}. Блоки й переходи до них буде прибрано з чернетки.', { count: number(deleteRequest.blocks.length) })
        : deleteRequest.blocks[0].title} />}
  </>;
}
