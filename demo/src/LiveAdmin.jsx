import React, { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BarChart3, Bot, ChevronRight, CircleCheck, Gift, LayoutDashboard, Menu, Search, Settings, ShieldCheck, Ticket, Trophy, Waypoints, X } from 'lucide-react';
import LanguageSelect from './LanguageSelect';
import WorkspaceSearch from './WorkspaceSearch';
import { LiveAuthentication, LiveSettings, LiveTeam, ResourceState } from './LiveAccounts';
import { LiveBotActions, LiveBotForm, LiveOverview } from './LiveBots';
import { Bots, initials } from './Management';
import { Brand, Empty, IconButton } from './ui';
import { getLanguage, subscribeLanguage, t } from './i18n.js';
import { studioApi } from './studio-api.js';
import { useLiveResource } from './live-resource.js';

const Studio = lazy(() => import('./Studio'));
const Results = lazy(() => import('./StudioResults'));
const Loyalty = lazy(() => import('./LiveLoyalty'));
const Giveaways = lazy(() => import('./LiveGiveaways'));
const Vouchers = lazy(() => import('./Vouchers'));
const Analytics = lazy(() => import('./Analytics'));
const platformPages = [
  ['overview', 'Огляд', LayoutDashboard], ['bots', 'Мої боти', Bot], ['builder', 'Конструктор', Waypoints],
  ['quizzes', 'Квізи та вікторини', Trophy], ['loyalty', 'Лояльність', Gift], ['giveaways', 'Розіграші', Gift],
  ['vouchers', 'Ваучери', Ticket], ['analytics', 'Аналітика', BarChart3],
];
const settingsPage = ['settings', 'Налаштування', Settings];
const teamPage = ['team', 'Команда й доступ', ShieldCheck];
const pages = [...platformPages, settingsPage, teamPage];
const botPages = new Set(['builder', 'quizzes', 'loyalty', 'giveaways', 'vouchers', 'analytics', 'results', 'preview']);
const scenarioPages = new Set(['builder', 'quizzes', 'vouchers', 'preview']);

function readLocation() {
  const fragment = window.location.hash.slice(1);
  const queryStart = fragment.indexOf('?');
  const path = queryStart < 0 ? fragment : fragment.slice(0, queryStart);
  const query = queryStart < 0 ? '' : fragment.slice(queryStart + 1);
  const [section, pathId] = path.split('/', 2);
  const legacyId = !fragment ? new URLSearchParams(window.location.search).get('bot') : '';
  const page = legacyId ? 'builder' : pages.some(([id]) => id === section) || ['results', 'preview'].includes(section)
    ? section : 'overview';
  let id;
  try { id = decodeURIComponent(pathId ?? legacyId ?? ''); } catch { id = ''; }
  return { page, id, query, params: new URLSearchParams(query) };
}

const loadBots = signal => studioApi.list(signal, { authenticated: true });

function LiveWorkspace({ actor }) {
  const [location, setLocation] = useState(readLocation);
  const [selectedId, setSelectedId] = useState(location.id);
  const [menu, setMenu] = useState(false);
  const [form, setForm] = useState(undefined);
  const [actions, setActions] = useState(null);
  const [message, setMessage] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const main = useRef(null);
  const closeMenu = useRef(null);
  const openMenu = useRef(null);
  const draft = useRef(null);
  const toast = useRef(null);
  const onStore = useCallback(store => { draft.current = store; }, []);
  const botsResource = useLiveResource(loadBots);
  const bots = botsResource.data ?? [];
  const bot = bots.find(item => item.id === (location.id || selectedId)) ?? bots[0];
  const page = location.page;
  const editor = page === 'builder' && Boolean(bot);
  const name = pages.find(([id]) => id === page)?.[1] ?? 'Конструктор';
  const managementPages = actor.role === 'superadmin' ? [teamPage, settingsPage] : [settingsPage];
  const request = studioApi.request;

  useEffect(() => {
    function update() {
      const next = readLocation();
      setLocation(next);
      if (next.id) setSelectedId(next.id);
      setMenu(false);
      window.scrollTo(0, 0);
      requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
    }
    function shortcuts(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener('hashchange', update);
    window.addEventListener('keydown', shortcuts);
    return () => {
      window.removeEventListener('hashchange', update);
      window.removeEventListener('keydown', shortcuts);
      clearTimeout(toast.current);
    };
  }, []);

  useEffect(() => {
    if (!menu) return;
    closeMenu.current?.focus();
    function escape(event) {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      setMenu(false);
      requestAnimationFrame(() => openMenu.current?.focus());
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [menu]);

  function notify(message) {
    clearTimeout(toast.current);
    setMessage(message);
    toast.current = setTimeout(() => setMessage(''), 5000);
  }

  async function go(hash) {
    if (draft.current && !await draft.current.settle()) return;
    window.location.hash = hash;
    setMenu(false);
  }

  function navLink(event, hash) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void go(hash);
  }

  function openBot(id) { void go('builder/' + encodeURIComponent(id)); }
  function setBot(id) { if (id !== bot?.id) void go(page + '/' + encodeURIComponent(id)); }
  function saved(id, notice) {
    botsResource.reload();
    if (notice) notify(notice);
    if (form === null && id) openBot(id);
  }

  const botControls = { bots, newBot: () => setForm(null), openBot, onActions: setActions };
  const common = { bot, bots, setBot, request, notify, query: location.query };
  const menuToggle = className => <IconButton ref={openMenu} className={className} icon={Menu} label={t('Відкрити навігацію')}
    aria-controls="primary-sidebar" aria-expanded={menu} onClick={() => setMenu(value => !value)} />;

  let content;
  if (page === 'settings') content = <LiveSettings actor={actor} notify={notify} />;
  else if (page === 'team') content = actor.role === 'superadmin'
    ? <LiveTeam actor={actor} request={request} notify={notify} /> : <Empty title={t('Доступ обмежено')} />;
  else if (!botsResource.data) content = <ResourceState resource={botsResource} />;
  else if (page === 'overview') content = <LiveOverview {...botControls} notify={notify} />;
  else if (page === 'bots') content = <Bots data={{ bots }} {...botControls} live />;
  else if (botPages.has(page) && (!bot || (location.id && bot.id !== location.id))) {
    content = <Empty title={t(location.id ? 'Бот недоступний' : 'Спочатку створіть бота')}>
      <a className="button secondary" href="#bots">{t('Мої боти')}</a>
    </Empty>;
  } else if (scenarioPages.has(page)) {
    content = <Studio key={bot.id} id={bot.id} bots={bots} location={location} setBot={setBot} notify={notify}
      navigation={menuToggle()} onStore={onStore}>
      {detail => <Vouchers key={detail.id} {...common} data={{ bots }} bot={detail} live />}
    </Studio>;
  } else if (page === 'results') {
    const blockId = location.params.get('block') ?? '';
    content = <Results key={bot.id + '/' + blockId} botId={bot.id} blockId={blockId} />;
  } else {
    const Page = { loyalty: Loyalty, giveaways: Giveaways, analytics: Analytics }[page];
    content = <Page key={bot.id} {...common} data={{ bots }} live />;
  }

  return <div className={'shell' + (editor ? ' shell-editor' : '')}>
    <a className="skip" href="#main-area" onClick={event => { event.preventDefault(); main.current?.focus(); }}>{t('Перейти до вмісту')}</a>
    <aside id="primary-sidebar" className={'sidebar' + (menu ? ' mobile-open' : '')}>
      <div className="sidebar-brand">
        <a className="brand-link" href="#overview" onClick={event => navLink(event, 'overview')}><Brand /></a>
        {menu && <IconButton ref={closeMenu} icon={X} label={t('Закрити меню')} onClick={() => {
          setMenu(false);
          requestAnimationFrame(() => openMenu.current?.focus());
        }} />}
      </div>
      <nav className="sidebar-nav" aria-label={t('Робочий простір')}>
        {[[ 'ПЛАТФОРМА', platformPages ], [ 'КЕРУВАННЯ', managementPages ]].map(([label, links]) =>
          <React.Fragment key={label}><p>{t(label)}</p>
            {links.map(([id, label, Icon]) => {
              const hash = id + (bot && botPages.has(id) ? '/' + encodeURIComponent(bot.id) : '');
              return <a key={id} href={'#' + hash} aria-label={t(label)} title={t(label)}
                aria-current={page === id ? 'page' : undefined} onClick={event => navLink(event, hash)}>
                <Icon size={18} aria-hidden="true" /><span>{t(label)}</span>
              </a>;
            })}
          </React.Fragment>)}
      </nav>
      <div className="sidebar-footer">
        {(!editor || menu) && <LanguageSelect />}
        <button type="button" className="profile" aria-label={t('Налаштування')} onClick={() => void go('settings')}>
          <span className="avatar">{initials(actor.name)}</span><span><strong>{actor.name}</strong></span>
        </button>
      </div>
    </aside>
    {menu && <button className="mobile-backdrop" type="button" aria-label={t('Закрити навігацію')} onClick={() => setMenu(false)} />}
    <div className="shell-body" inert={editor && menu ? '' : undefined}>
      {!editor && <header className="topbar">{menuToggle('mobile-menu')}
        <div className="breadcrumbs"><a href="#overview" onClick={event => navLink(event, 'overview')}>{t('Робочий простір')}</a>
          <ChevronRight size={14} aria-hidden="true" /><span>{t(name)}</span></div>
        <div className="top-actions"><button type="button" className="global-search" onClick={() => setSearchOpen(true)}
          aria-label={t('Пошук у Brandbot')}><Search size={17} aria-hidden="true" /><span>{t('Пошук...')}</span><kbd>Ctrl K</kbd></button></div>
      </header>}
      <main className={editor ? 'main editor-main' : 'main'} id="main-area" tabIndex={-1} ref={main}>
        <Suspense fallback={<p role="status">{t('Завантаження…')}</p>}>{content}</Suspense>
      </main>
    </div>
    {form !== undefined && <LiveBotForm bot={form} request={request} close={() => setForm(undefined)} saved={saved} />}
    {actions && <LiveBotActions bot={actions} request={request} close={() => setActions(null)} configure={setForm} openBot={openBot} saved={saved} />}
    {searchOpen && <WorkspaceSearch bots={bots} pages={[...platformPages, ...managementPages]}
      close={() => setSearchOpen(false)} go={go} openBot={openBot} />}
    <div className="toast-region" role="status">{message && <div className="toast"><CircleCheck size={19} aria-hidden="true" />
      <span>{t(message)}</span><IconButton icon={X} label={t('Приховати сповіщення')} onClick={() => setMessage('')} />
    </div>}</div>
  </div>;
}

export default function LiveAdmin() {
  const language = useSyncExternalStore(subscribeLanguage, getLanguage);
  const [actor, setActor] = useState(undefined);
  const [error, setError] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = 'Brandbot';
  }, [language]);
  useEffect(() => {
    const controller = new AbortController();
    const unsubscribe = studioApi.subscribeSession(setActor);
    studioApi.session(controller.signal).catch(error => {
      if (!controller.signal.aborted && error.status !== 401) setError(error);
    });
    return () => { controller.abort(); unsubscribe(); };
  }, [retry]);

  if (actor === undefined) return <div className="login-page"><section className="panel login-panel">
    <div className="login-heading"><Brand compact /><LanguageSelect /></div>
    <ResourceState resource={{ error, reload: () => { setError(null); setRetry(value => value + 1); } }} />
  </section></div>;
  if (!actor || actor.mustChangePassword) return <LiveAuthentication actor={actor} />;
  return <LiveWorkspace key={actor.id} actor={actor} />;
}
