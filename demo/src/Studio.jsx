import React, { useEffect, useMemo, useSyncExternalStore } from 'react';
import Builder, { TestChat } from './Builder';
import { Quizzes } from './Campaigns';
import StudioResults from './StudioResults';
import { WorkspaceStatus } from './WorkspaceScreens';
import { Button, Empty } from './ui';
import { setBlocksArchived } from './campaign-archive.js';
import { removeDraftBlocks } from './domain.js';
import { t } from './i18n.js';
import { studioApi } from './studio-api.js';
import { createRemoteWorkspace } from './workspace-store.js';

const previewHandlers = {
  record: () => '', log: () => {},
  rewards: () => t('Тестовий чат використовує демонстраційні винагороди.'),
};

export default function Studio({ id, bots, location, setBot, notify, navigation, onStore, children }) {
  const store = useMemo(() => createRemoteWorkspace({ api: {
    load: signal => studioApi.load(id, signal),
    save: (changes, revision) => studioApi.save(id, changes.bots[0], revision),
  } }), [id]);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const bot = snapshot.state?.bots[0];

  useEffect(() => {
    const controller = new AbortController();
    onStore(store);
    void store.load(controller.signal);
    return () => { controller.abort(); onStore(null); };
  }, [store, onStore]);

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

  if (!bot || snapshot.phase !== 'ready') {
    return snapshot.phase === 'load-error' ? <div className="panel panel-inset">
      <p role="alert">{t(typeof snapshot.requestError === 'string' ? snapshot.requestError : 'Не вдалося відкрити конструктор')}</p>
      <Button onClick={() => void store.load()}>{t('Спробувати знову')}</Button>
    </div> : <p role="status">{t('Завантажуємо конструктор…')}</p>;
  }

  let content;
  if (location.page === 'preview') {
    content = bot.published.length > 0
      ? <TestChat bot={{ ...bot, blocks: bot.published }} {...previewHandlers} start={location.params.get('start') ?? ''}
        label={t('Опублікована версія')} close={() => { window.location.hash = 'builder/' + encodeURIComponent(bot.id); }} />
      : <Empty title={t('Сценарій недоступний')} />;
  } else if (location.page === 'quizzes') {
    content = <Quizzes data={{ ...snapshot.state, attempts: [] }} bot={bot} bots={bots} setBot={setBot} change={store.change}
      setBlockArchive={archive} notify={notify} renderResults={block =>
        <StudioResults key={block.id} botId={id} blockId={block.id} embedded />} />;
  } else if (location.page === 'builder') {
    content = <Builder key={location.params.get('block') ?? ''} bot={bot} bots={bots} setBot={setBot}
      update={(botId, patch) => changeBot(botId, current => ({ ...current, ...(typeof patch === 'function' ? patch(current) : patch) }))}
      publish={publish} setBlockArchive={archive} notify={notify} {...previewHandlers}
      focusBlock={location.params.get('block')} deleteDraftBlocks={(botId, blocks, options) =>
        changeBot(botId, current => removeDraftBlocks(current, blocks.map(block => block.id), options))}
      resultsHref={block => '#results/' + encodeURIComponent(bot.id) + '?' + new URLSearchParams({ block: block.id })}
      navigation={navigation} />;
  } else {
    content = children(bot);
  }

  return <>
    <WorkspaceStatus snapshot={snapshot} store={store} />
    {snapshot.committing && <p className="studio-publication-status" role="status">{t('Публікуємо сценарій…')}</p>}
    <div className={location.page === 'builder' ? 'studio-canvas' : undefined} inert={snapshot.committing ? '' : undefined}>{content}</div>
  </>;
}
