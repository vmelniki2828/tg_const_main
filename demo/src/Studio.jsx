import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, CircleCheck, X } from 'lucide-react';
import Builder, { TestChat } from './Builder';
import StudioResults from './StudioResults';
import LanguageSelect from './LanguageSelect';
import { WorkspaceStatus } from './WorkspaceScreens';
import { Brand, Button, IconButton } from './ui';
import { setBlocksArchived } from './campaign-archive.js';
import { removeDraftBlocks } from './domain.js';
import { getLanguage, subscribeLanguage, t } from './i18n.js';
import { studioApi } from './studio-api.js';
import { createRemoteWorkspace } from './workspace-store.js';

function locationState() {
  const [path, search = ''] = window.location.hash.slice(1).split('?', 2);
  const [page, id] = path.split('/', 2);
  return { page, id, params: new URLSearchParams(search) };
}

function legacyHref(botId) {
  return '/?' + new URLSearchParams({ bot: botId });
}

function StudioScreen({ title, busy, error, retry, children }) {
  return <div className="login-page"><section className="panel login-panel" aria-busy={busy}>
    <div className="login-heading"><Brand compact /><LanguageSelect /></div>
    <h1>{t(title)}</h1>
    {busy && <progress aria-label={t(title)} />}
    {error && <p role="alert">{error}</p>}
    {children}
    {retry && <Button onClick={retry}>{t('Спробувати знову')}</Button>}
    <a className="button secondary" href="/">{t('Повернутися до адмінки')}</a>
  </section></div>;
}

function StudioBot({ id, bots, location }) {
  const store = useMemo(() => createRemoteWorkspace({ api: {
    load: signal => studioApi.load(id, signal),
    save: (changes, revision) => studioApi.save(id, changes.bots[0], revision),
  } }), [id]);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const bot = snapshot.state?.bots[0];
  const [message, notify] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void store.load(controller.signal);
    return () => controller.abort();
  }, [store]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => notify(''), 5500);
    return () => clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    if (snapshot.save === 'saved' && !snapshot.committing) return;
    const preventLoss = event => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', preventLoss);
    return () => window.removeEventListener('beforeunload', preventLoss);
  }, [snapshot.save, snapshot.committing]);

  function changeBot(botId, updater) {
    if (botId !== id) return false;
    return store.change(state => {
      const current = state.bots[0];
      const next = updater(current);
      return next === current ? state : { ...state, bots: [next] };
    });
  }

  function update(botId, patch) {
    return changeBot(botId, current => ({ ...current, ...(typeof patch === 'function' ? patch(current) : patch) }));
  }

  function archive(botId, blocks, archived) {
    const changed = changeBot(botId, current => setBlocksArchived(current, blocks.map(block => block.id), archived, Date.now()));
    if (changed) notify(archived ? 'Перенесено в архів' : 'Повернено з архіву');
    return changed;
  }

  async function publish(botId) {
    let restartPending;
    try {
      const committed = await store.commit(async revision => {
        const result = await studioApi.publish(botId, revision);
        restartPending = result.restartPending;
        return result;
      });
      if (committed) notify(restartPending ? 'Сценарій збережено. Очікуємо оновлення бота.' : 'Сценарій опубліковано');
      return { ok: committed };
    } catch (error) {
      notify(error.message);
      return { ok: false, blockId: error.blockId };
    }
  }

  async function selectBot(botId) {
    if (botId !== id && await store.settle()) window.location.hash = 'builder/' + botId;
  }

  if (!bot || snapshot.phase !== 'ready') {
    const busy = snapshot.phase !== 'load-error';
    return <StudioScreen title={busy ? 'Завантажуємо конструктор…' : 'Не вдалося відкрити конструктор'}
      busy={busy} error={typeof snapshot.requestError === 'string' ? snapshot.requestError : undefined}
      retry={busy ? undefined : () => store.load()} />;
  }

  const previewHandlers = { record: () => '', log: () => {}, rewards: () => t('Тестовий чат використовує демонстраційні винагороди.') };
  if (location.page === 'results') {
    const blockId = location.params.get('block') ?? '';
    return <StudioResults key={blockId} botId={id} blockId={blockId} />;
  }

  if (location.page === 'preview') {
    const blocks = bot.published;
    return <StudioScreen title={bot.name}>
      {blocks.length > 0 && <TestChat bot={{ ...bot, blocks }} {...previewHandlers} start={location.params.get('start') ?? ''}
        label={t('Опублікована версія')} close={() => { window.location.hash = 'builder/' + bot.id; }} />}
    </StudioScreen>;
  }

  return <div className="studio-shell">
    <WorkspaceStatus snapshot={snapshot} store={store} />
    {snapshot.committing && <p className="studio-publication-status" role="status">{t('Публікуємо сценарій…')}</p>}
    <main className="main editor-main" inert={snapshot.committing ? '' : undefined}>
      <Builder key={location.params.get('block') || ''} bot={bot} bots={bots} setBot={selectBot} update={update}
        publish={publish} setBlockArchive={archive} notify={notify} {...previewHandlers}
        focusBlock={location.params.get('block')} deleteDraftBlocks={(botId, blocks, options) =>
          changeBot(botId, current => removeDraftBlocks(current, blocks.map(block => block.id), options))}
        resultsHref={block => '#results/' + bot.id + '?' + new URLSearchParams({ block: block.id })}
        navigation={<><a className="icon-button" href={legacyHref(bot.id)} title={t('Повернутися до адмінки')}
          aria-label={t('Повернутися до адмінки')}><ArrowLeft size={19} aria-hidden="true" /></a><LanguageSelect /></>} />
    </main>
    <div className="toast-region" role="status">{message && <div className="toast"><CircleCheck size={19} aria-hidden="true" />
      <span>{t(message)}</span><IconButton icon={X} label={t('Приховати сповіщення')} onClick={() => notify('')} />
    </div>}</div>
  </div>;
}

export default function Studio() {
  useSyncExternalStore(subscribeLanguage, getLanguage);
  const [location, setLocation] = useState(locationState);
  const [bots, setBots] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const update = () => setLocation(locationState());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    studioApi.list(controller.signal).then(setBots, failure => {
      if (!controller.signal.aborted) setError(failure);
    });
    return () => controller.abort();
  }, [attempt]);

  if (error) return <StudioScreen title={error.status === 401 ? 'Увійдіть до адмінки' : 'Не вдалося відкрити конструктор'}
    error={error.status === 401 ? undefined : error.message} retry={error.status === 401 ? undefined : () => setAttempt(value => value + 1)} />;
  if (!bots) return <StudioScreen title="Завантажуємо конструктор…" busy />;
  const id = location.id || bots[0]?.id;
  if (!bots.some(bot => bot.id === id)) return <StudioScreen title="Бот недоступний" />;
  return <StudioBot key={id} id={id} bots={bots} location={location} />;
}
