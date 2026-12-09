import { errorText, eventTitle, getLanguage, subscribeLanguage, t } from './i18n.js';
import LanguageSelect from './LanguageSelect';
import React, { Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, ArrowRight, BarChart3, Bell, Bot, ChevronDown, ChevronRight, CircleCheck, Database, FlaskConical, Gift, LayoutDashboard, LogOut, Menu, Pause, Play, Search, Settings, Settings2, ShieldCheck, Trash2, Ticket, Trophy, Waypoints, X } from 'lucide-react';
import '@fontsource-variable/inter';
import './styles.css';
import { createDemo, date, day, makeBot, periods, telegramHandle, uid } from './data';
import Dashboard from './Dashboard';
import Builder, { TestChat } from './Builder';
import Analytics from './Analytics';
import { Loyalty, Quizzes } from './Campaigns';
import Giveaways from './Giveaways';
import Vouchers from './Vouchers';
import { BotForm, Bots, initials, Login, Settings as WorkspaceSettings, Team } from './Management';
import { BotMark, Brand, Button, Confirm, Empty, IconButton, Modal } from './ui';
import { advanceJobs, chatRewards, logChat, migrateDemo, publishScenario, recordAttempt, removeDraftBlocks } from './domain';
import { activeScenario, setBlocksArchived } from './campaign-archive.js';
import { clearAssets, readProfile, saveProfile } from './local-store';
import { copiedWorkspace, productionStudio } from './workspace-mode';
import { createBrowserWorkspace, createRemoteWorkspace } from './workspace-store';
import { WorkspaceSample, WorkspaceScreen, WorkspaceStatus } from './WorkspaceScreens';

const Archive = lazy(() => import('./Archive'));
const Studio = lazy(() => import('./Studio'));

const platformPages = [
  ['overview', 'Огляд', LayoutDashboard], ['bots', 'Мої боти', Bot], ['builder', 'Конструктор', Waypoints],
  ['quizzes', 'Квізи та вікторини', Trophy], ['loyalty', 'Лояльність', Gift], ['giveaways', 'Розіграші', Gift],
  ['vouchers', 'Ваучери', Ticket], ['analytics', 'Аналітика', BarChart3],
  ...(copiedWorkspace ? [['archive', 'Архів даних', Database]] : []),
];
const managementPages = [['team', 'Команда й доступ', ShieldCheck], ['settings', 'Налаштування', Settings]];
const pages = [...platformPages, ...managementPages];
function route() {
  const hash = window.location.hash.slice(1);
  const separator = hash.indexOf('?');
  const path = separator < 0 ? hash : hash.slice(0, separator);
  const query = separator < 0 ? '' : hash.slice(separator + 1);
  const [page, bot] = path.split('/');
  return { page: page === 'preview' || pages.some(item => item[0] === page) ? page : 'overview',
    bot, query, start: new URLSearchParams(query).get('start') || '' };
}

function GlobalSearch({ data, close, go, openBot }) {
  const [term, setTerm] = useState('');
  const q = term.trim().toLowerCase();
  const botResults = data.bots.filter(bot => (bot.name + ' ' + bot.handle).toLowerCase().includes(q));
  const pageResults = pages.filter(item => t(item[1]).toLocaleLowerCase().includes(q));
  return <Modal title={t("Пошук у Brandbot")} close={close}>
    <div className="dialog-content search-dialog">
      <label className="search-field"><Search size={19} /><input type="search" autoFocus aria-label={t("Шукати бота або розділ")} placeholder={t("Ім’я бота або розділ")} value={term} onChange={e => setTerm(e.target.value)} /></label>
      <div className="choice-list">
        {botResults.map(bot => <button key={bot.id} type="button" onClick={() => { openBot(bot.id); close(); }}><BotMark bot={bot} /><strong>{bot.name}</strong><ArrowRight size={17} /></button>)}
        {pageResults.map(([id, name, Icon]) => <button type="button" key={id} onClick={() => { go(id); close(); }}><Icon size={18} /><strong>{t(name)}</strong><ArrowRight size={17} /></button>)}
      </div>
      {!botResults.length && !pageResults.length && <Empty />}
    </div>
  </Modal>;
}

function WorkspaceApp() {
  const language = useSyncExternalStore(subscribeLanguage, getLanguage);
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = t('Brandbot — демо робочого простору');
  }, [language]);
  const [store] = useState(() => copiedWorkspace ? createRemoteWorkspace() : createBrowserWorkspace());
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    if (!copiedWorkspace) return;
    const controller = new AbortController();
    store.load(controller.signal);
    return () => controller.abort();
  }, [store]);
  useEffect(() => {
    if (snapshot.save === 'saved') return;
    const beforeUnload = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [snapshot.save]);
  if (!snapshot.state) return <WorkspaceScreen snapshot={snapshot} retry={() => store.load()} />;
  return <App store={store} snapshot={snapshot} />;
}

function App({ store, snapshot }) {
  const data = snapshot.state;
  const [actorId, setActorId] = useState(readProfile);
  const [location, setLocation] = useState(route);
  const [botId, setBotId] = useState(() => route().bot || 'pulse');
  const [period, setPeriod] = useState('30');
  const [formBot, setFormBot] = useState(undefined);
  const [actionBot, setActionBot] = useState(null);
  const [deleteBot, setDeleteBot] = useState(null);
  const [overlay, setOverlay] = useState(null);
  const [unread, setUnread] = useState(true);
  const [menu, setMenu] = useState(false);
  const [message, setMessage] = useState('');
  const toast = useRef(null);
  const content = useRef(null);
  const navToggle = useRef(null);
  const navClose = useRef(null);
  const page = location.page;
  const focusBlock = page === 'builder' ? new URLSearchParams(location.query).get('block') : null;
  const activeSection = pages.find(item => item[0] === page);
  const actor = data.team.find(person => person.id === actorId && person.active);
  const bot = data.bots.find(item => item.id === botId) || data.bots[0];
  const editorMode = page === 'builder' && Boolean(bot);
  const previewBot = page === 'preview' && data.bots.find(item => item.id === location.bot && item.published.length);

  function notify(text) {
    clearTimeout(toast.current);
    setMessage(text);
    toast.current = setTimeout(() => setMessage(''), 4000);
  }
  useEffect(() => {
    const timer = setInterval(() => store.change(current => advanceJobs(current, Date.now())), 350);
    return () => clearInterval(timer);
  }, [store]);
  useEffect(() => {
    const onHash = () => {
      const next = route();
      setLocation(next);
      if (next.bot) setBotId(next.bot);
      setMenu(false);
      window.scrollTo(0, 0);
      requestAnimationFrame(() => content.current?.focus({ preventScroll: true }));
    };
    const onKey = event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        setOverlay('search');
      }
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('keydown', onKey); clearTimeout(toast.current); };
  }, []);

  useEffect(() => {
    if (!editorMode || !menu) return;
    navClose.current?.focus();
    function onEscape(event) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) closeNavigation();
    }
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [editorMode, menu]);

  function closeNavigation() {
    setMenu(false);
    requestAnimationFrame(() => navToggle.current?.focus());
  }
  function openActivity() {
    setOverlay('activity');
    setUnread(false);
  }
  function go(id) { window.location.hash = id; setMenu(false); }
  function openBot(id) { setBotId(id); go('builder/' + id); }
  function selectBot(id) { setBotId(id); if (page === 'builder') go('builder/' + id); }
  function change(updater, event) {
    const item = event && { id: uid(), title: event, detail: activeSection?.[1] || 'Демо', when: day(0) };
    const changed = store.change(current => {
      const next = updater(current);
      return item && next !== current ? { ...next, events: [item, ...next.events].slice(0, 80) } : next;
    });
    if (item && changed) setUnread(true);
    return changed;
  }
  function changeBot(id, updater, event) {
    return change(state => {
      const current = state.bots.find(item => item.id === id);
      if (!current) return state;
      const next = updater(current);
      return next === current ? state : { ...state, bots: state.bots.map(item => item === current ? next : item) };
    }, event);
  }
  function updateBot(id, patch, event) {
    return changeBot(id, current => ({ ...current, ...(typeof patch === 'function' ? patch(current) : patch), updated: day(0) }), event);
  }
  function setBlockArchive(id, blocks, archived) {
    const now = Date.now();
    const message = blocks.length > 1 ? t('Перенесено в архів блоків: {count}', { count: blocks.length })
      : t(archived ? 'Перенесено в архів' : 'Повернено з архіву');
    const event = blocks.length === 1 ? message + ' · ' + blocks[0].title : message;
    const changed = changeBot(id, current => setBlocksArchived(current, blocks.map(block => block.id), archived, now), event);
    if (changed) notify(message);
    return changed;
  }
  function deleteDraftBlocks(id, blocks, options) {
    return changeBot(id, current => {
      const next = removeDraftBlocks(current, blocks.map(block => block.id), options);
      return next === current ? current : { ...next, updated: day(0) };
    });
  }
  function switchProfile(id) {
    setActorId(id);
    if (!id) setOverlay(null);
    try { saveProfile(id); } catch { /* The current session still works. */ }
  }
  async function reset() {
    if (copiedWorkspace) {
      if (await store.reset()) {
        setBotId('');
        switchProfile('owner');
        go('overview');
        notify("Робочу копію відновлено");
      }
      return;
    }
    try { await clearAssets(); } catch { notify("Вкладення не вдалося очистити."); return; }
    store.change(() => migrateDemo(createDemo()));
    switchProfile('owner');
    setBotId('pulse');
    go('overview');
    notify("Демо відновлено");
  }
  function saveBot(values) {
    if (formBot) {
      updateBot(formBot.id, values, 'Збережено налаштування · ' + values.name);
      notify("Налаштування збережено");
    } else {
      const next = makeBot(values);
      next.versions = [];
      const loyalty = { enabled: false, requires: true, channel: '', channelTitle: '', auto: false, nextCheckAt: 0, missing: 'Підпишись на канал, щоб отримати бонус.',
        rewards: Object.fromEntries(periods.map(period => [period, { enabled: false, message: '' }])) };
      change(state => ({ ...state, bots: [next, ...state.bots], loyalty: { ...state.loyalty, [next.id]: loyalty } }), 'Створено бота · ' + next.name);
      openBot(next.id);
      notify("Бота створено");
    }
    setFormBot(undefined);
  }
  function savePublication(id, forceActive = false) {
    const target = store.getSnapshot().state.bots.find(item => item.id === id);
    if (!target) return { ok: false };
    try { updateBot(id, publishScenario(target, Date.now(), forceActive), 'Опубліковано сценарій · ' + target.name); }
    catch (error) {
      notify(errorText(error));
      return { ok: false, blockId: error.blockId };
    }
    notify("Сценарій опубліковано");
    return { ok: true };
  }
  const tester = actor || { id: 'preview', name: 'Гість демо' };
  function record(botId, block, success, score, answers, elapsedMs) {
    const result = recordAttempt(store.getSnapshot().state, { botId, actor: tester, block, success, score, answers, elapsedMs, id: uid(), now: Date.now() });
    store.change(() => result.state);
    return result.code;
  }
  function log(botId, sessionId, events, source) {
    change(state => logChat(state, { botId, actor: tester, sessionId, events, source, now: Date.now() }));
  }
  function rewards(botId) {
    const state = store.getSnapshot().state;
    return chatRewards(state, botId, 'demo-tester-' + tester.id);
  }
  if (snapshot.phase !== 'ready') return <WorkspaceScreen snapshot={snapshot} />;
  if (page === 'preview') return <div className="login-page"><section className="panel login-panel"><div className="login-heading"><Brand compact /><LanguageSelect /></div>
    <h1>{previewBot ? previewBot.name : t("Сценарій недоступний")}</h1>
    <a className="button secondary" href={previewBot ? '#builder/' + previewBot.id : '#overview'}>{t("До робочого простору")}</a>
    <WorkspaceStatus snapshot={snapshot} store={store} />
    {previewBot && <TestChat key={previewBot.id + '/' + location.start}
      bot={{ ...previewBot, blocks: activeScenario(previewBot.published, previewBot.archivedCampaigns) }}
      start={location.start} label={t("Опублікована версія")} close={() => go('builder/' + previewBot.id)}
      record={(...args) => record(previewBot.id, ...args)} log={(...args) => log(previewBot.id, ...args)} rewards={rewards} />}
  </section></div>;
  if (!actor || actor.reset) return <Login team={data.team} requiredProfile={actor?.id} enter={switchProfile} change={change}>
    <WorkspaceStatus snapshot={snapshot} store={store} />
  </Login>;

  const sectionName = t(activeSection[1]);
  return <div className={editorMode ? "shell shell-editor" : "shell"}>
    <a className="skip" href="#main-area" onClick={e => { e.preventDefault(); content.current?.focus(); }}>{t("Перейти до вмісту")}</a>
    <aside className={'sidebar' + (menu ? ' mobile-open' : '')} id="primary-sidebar">
      <div className="sidebar-brand">
        <a className="brand-link" href="#overview" aria-label={t("Brandbot · Огляд")} onClick={() => setMenu(false)}><Brand /></a>
        {editorMode && menu && <IconButton icon={X} label={t("Закрити меню")} onClick={closeNavigation} ref={navClose} />}
      </div>
      <div className="workspace-selector"><span className="workspace-icon"><FlaskConical size={17} /></span><span><strong>{copiedWorkspace ? t("Робоча копія") : t("Демо-простір")}</strong><small>{copiedWorkspace ? t("Приватне середовище") : t("Локальне середовище")}</small></span></div>
      <nav className="sidebar-nav" aria-label={t("Робочий простір")}>
        <p>{t("ПЛАТФОРМА")}</p>
        {platformPages.map(([id, name, Icon]) => <a href={'#' + id} key={id} aria-label={t(name)} title={editorMode && !menu ? t(name) : undefined} aria-current={page === id ? 'page' : undefined} onClick={() => setMenu(false)}>
          <Icon size={18} strokeWidth={1.85} /><span>{t(name)}</span>{id === 'bots' && <small>{data.bots.length}</small>}
        </a>)}
        <p>{t("КЕРУВАННЯ")}</p>
        {managementPages.map(([id, name, Icon]) => <a href={'#' + id} key={id} aria-label={t(name)} title={editorMode && !menu ? t(name) : undefined} aria-current={page === id ? 'page' : undefined} onClick={() => setMenu(false)}><Icon size={18} strokeWidth={1.85} /><span>{t(name)}</span></a>)}
      </nav>
      {editorMode && menu && <div className="editor-sidebar-actions">
        <IconButton icon={Search} label={t("Пошук у Brandbot")} onClick={() => { closeNavigation(); setOverlay('search'); }} />
        <span className="bell-wrap"><IconButton icon={Bell} label={t("Сповіщення")} onClick={() => { closeNavigation(); openActivity(); }} />{unread && <i />}</span>
      </div>}
      <div className="sidebar-footer">
        {(!editorMode || menu) && <LanguageSelect />}
        <button type="button" className="profile" aria-label={actor.name} title={editorMode && !menu ? actor.name : undefined} onClick={() => { setOverlay('profile'); setMenu(false); }}><span className="avatar">{initials(actor.name)}</span>
          <span><strong>{actor.name}</strong><small>{actor.role === 'owner' ? t("Суперадмін") : t("Адміністратор")}</small></span><ChevronDown size={16} /></button>
      </div>
    </aside>
    {menu && <button className="mobile-backdrop" type="button" tabIndex={editorMode ? -1 : undefined} aria-label={t("Закрити навігацію")} onClick={closeNavigation} />}
    <div className="shell-body" inert={editorMode && menu ? "" : undefined}>
      {!editorMode && <header className="topbar">
        <IconButton icon={Menu} label={t("Відкрити навігацію")} aria-controls="primary-sidebar" aria-expanded={menu} className="mobile-menu" onClick={() => setMenu(!menu)} />
        <div className="breadcrumbs"><a href="#overview">{t("Робочий простір")}</a><ChevronRight size={14} /><span>{sectionName}</span></div>
        <div className="top-actions">
          <button type="button" className="global-search" onClick={() => setOverlay('search')} aria-label={t("Пошук у Brandbot")}><Search size={17} /><span>{t("Пошук...")}</span><kbd>Ctrl K</kbd></button>
          <span className="demo-badge"><span /> {copiedWorkspace ? t("Копія БД") : t("Демо")}</span>
          <span className="bell-wrap"><IconButton icon={Bell} label={t("Сповіщення")} onClick={openActivity} />{unread && <i />}</span>
        </div>
      </header>}
      <WorkspaceStatus snapshot={snapshot} store={store} />
      <main className={editorMode ? "main editor-main" : "main"} id="main-area" ref={content} tabIndex={-1}>
        {copiedWorkspace && ['analytics', 'quizzes', 'loyalty', 'giveaways', 'vouchers'].includes(page) && <WorkspaceSample />}
        {page === 'overview' && <Dashboard data={data} period={period} setPeriod={setPeriod} newBot={() => setFormBot(null)} openBot={openBot} onActions={setActionBot} notify={notify} />}
        {page === 'bots' && <Bots data={data} newBot={() => setFormBot(null)} openBot={openBot} onActions={setActionBot} />}
        {page === 'builder' && <Builder key={JSON.stringify([bot?.id, focusBlock])} focusBlock={focusBlock} bot={bot} bots={data.bots} setBot={selectBot} update={updateBot} publish={savePublication} notify={notify} record={record} log={log} rewards={rewards}
          setBlockArchive={setBlockArchive} deleteDraftBlocks={deleteDraftBlocks}
          navigation={<IconButton icon={Menu} label={t("Відкрити навігацію")} aria-controls="primary-sidebar" aria-expanded={menu}
            ref={navToggle} onClick={() => setMenu(true)} />} />}
        {page === 'quizzes' && <Quizzes key={bot?.id} data={data} bot={bot} bots={data.bots} setBot={selectBot} change={change}
          setBlockArchive={setBlockArchive} notify={notify} />}
        {page === 'loyalty' && <Loyalty key={bot?.id} data={data} bot={bot} bots={data.bots} setBot={selectBot} change={change} notify={notify} />}
        {page === 'giveaways' && <Giveaways data={data} bots={data.bots} selectedBot={bot?.id} change={change} notify={notify} />}
        {page === 'vouchers' && <Vouchers key={bot?.id} data={data} bot={bot} query={location.query} change={change} notify={notify} />}
        {page === 'analytics' && <Analytics data={data} bot={bot} bots={data.bots} setBot={selectBot} notify={notify} />}
        {page === 'archive' && <Suspense fallback={<p role="status">{t("Завантажуємо архів…")}</p>}>
          <Archive key={location.query} bots={data.bots} query={location.query} />
        </Suspense>}
        {page === 'team' && <Team data={data} actor={actor} change={change} notify={notify} />}
        {page === 'settings' && <WorkspaceSettings data={data} actor={actor} change={change} notify={notify} signOut={() => switchProfile('')} reset={reset} resetDisabled={copiedWorkspace && snapshot.save !== 'saved'} />}
      </main>
    </div>
    {formBot !== undefined && <BotForm bot={formBot} existing={data.bots} close={() => setFormBot(undefined)} save={saveBot} />}
    {actionBot && <Modal title={actionBot.name} detail={telegramHandle(actionBot.handle)} close={() => setActionBot(null)}>
      <div className="choice-list dialog-content">
        <button type="button" onClick={() => { openBot(actionBot.id); setActionBot(null); }}><Waypoints size={18} /><strong>{t("Відкрити конструктор")}</strong><ChevronRight size={17} /></button>
        <button type="button" onClick={() => { setFormBot(actionBot); setActionBot(null); }}><Settings2 size={18} /><strong>{t("Налаштування бота")}</strong><ChevronRight size={17} /></button>
        <button type="button" onClick={() => {
          if (actionBot.status === 'active') { updateBot(actionBot.id, { status: 'paused' }, 'Призупинено · ' + actionBot.name); notify("Бота призупинено"); }
          else if (actionBot.published.length) { updateBot(actionBot.id, { status: 'active', pausedByWorkspace: false }, 'Запущено · ' + actionBot.name); notify("Бота запущено"); }
          else savePublication(actionBot.id, true);
          setActionBot(null);
        }}>{actionBot.status === 'active' ? <Pause size={18} /> : <Play size={18} />}<strong>{actionBot.status === 'active' ? t("Призупинити") : t("Запустити")}</strong></button>
        <button type="button" className="danger-text" onClick={() => { setDeleteBot(actionBot); setActionBot(null); }}><Trash2 size={18} /><strong>{t("Видалити бота")}</strong></button>
      </div>
    </Modal>}
    {deleteBot && <Confirm title={t("Видалити бота?")} text={deleteBot.name + (copiedWorkspace ? t(" та пов’язані зміни буде видалено з робочої вибірки.") : t(" та пов’язані записи буде видалено з демо."))} close={() => setDeleteBot(null)} onConfirm={() => {
      const id = deleteBot.id;
      change(state => {
        const { [id]: removed, ...loyalty } = state.loyalty;
        const { [id]: removedCheck, ...checks } = state.checks;
        return { ...state, loyalty, checks, bots: state.bots.filter(item => item.id !== id), people: state.people.filter(item => item.botId !== id),
          codes: state.codes.filter(item => item.botId !== id), attempts: state.attempts.filter(item => item.botId !== id),
          activity: state.activity.filter(item => item.botId !== id), outbox: state.outbox.filter(item => item.botId !== id),
          giveaways: state.giveaways.filter(item => item.botId !== id) };
      }, 'Видалено бота · ' + deleteBot.name);
      if (botId === id) setBotId(data.bots.find(item => item.id !== id)?.id || '');
      notify("Бота видалено");
    }} />}
    {overlay === 'search' && <GlobalSearch data={data} go={go} openBot={openBot} close={() => setOverlay(null)} />}
    {overlay === 'activity' && <Modal title={t("Сповіщення")} detail={t("Останні дії в робочому просторі")} close={() => setOverlay(null)}>
      <div className="dialog-content event-list">{data.events.map(item => <article key={item.id}><span className="metric-icon tone-blue"><Activity size={17} /></span><div><strong>{eventTitle(item.title)}</strong><small>{t(item.detail)} · {date(item.when)}</small></div></article>)}</div>
    </Modal>}
    {overlay === 'profile' && <Modal title={actor.name} detail={actor.email} close={() => setOverlay(null)}>
      <div className="dialog-actions"><Button icon={LogOut} onClick={() => switchProfile('')}>{t("Змінити демо-профіль")}</Button><Button onClick={() => { go('settings'); setOverlay(null); }}>{t("Налаштування")}</Button></div>
    </Modal>}
    <div className="toast-region" role="status">{message && <div className="toast"><CircleCheck size={19} /><span>{t(message)}</span><IconButton icon={X} label={t("Приховати сповіщення")} onClick={() => setMessage('')} /></div>}</div>
  </div>;
}

createRoot(document.getElementById('root')).render(productionStudio
  ? <Suspense fallback={<p role="status">{t('Завантажуємо конструктор…')}</p>}><Studio /></Suspense>
  : <WorkspaceApp />);
