import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Gift, Plus } from 'lucide-react';
import { date } from './data';
import { createGiveawayApi } from './giveaway-api';
import { errorText, t } from './i18n';
import { matchesSearch } from './list-search';
import LiveGiveawayEditor from './LiveGiveawayEditor';
import { studioApi } from './studio-api';
import { BotSelect, Button, Empty, Field, Modal, PageHeader, PanelHeader, SearchField, SectionTabs, Status } from './ui';

const views = [['current', 'У роботі'], ['archive', 'Архів']];

export default function LiveGiveaways({ bots, bot, setBot, notify, request = studioApi.request }) {
  const api = useMemo(() => createGiveawayApi(request), [request]);
  const botId = bot?.id;
  const [index, setIndex] = useState({ rows: [], botId: null, error: '' });
  const [selection, setSelection] = useState('');
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState('');
  const [view, setView] = useState('current');
  const [creating, setCreating] = useState(false);
  const editor = useRef(null);

  useEffect(() => {
    if (!botId) return;
    const controller = new AbortController();
    api.list(botId, controller.signal).then(rows => setIndex({ rows, botId, error: '' }))
      .catch(error => { if (!controller.signal.aborted) setIndex({ rows: [], botId, error: errorText(error) }); });
    return () => controller.abort();
  }, [api, botId, revision]);

  const currentRows = index.botId === botId ? index.rows : [];
  const rows = currentRows.filter(item => (item.status === 'completed') === (view === 'archive'));
  const selected = rows.find(item => item._id === selection) ?? rows[0];
  const visible = rows.filter(item => matchesSearch(query, item.name, item.description));
  const choose = apply => {
    if (editor.current?.isBusy()) return;
    if (editor.current?.hasChanges() && !window.confirm(t('Зміни не збережено. Вийти з редактора?'))) return;
    apply();
  };

  function reload() {
    setRevision(value => value + 1);
  }

  function updateRow(giveaway) {
    setIndex(current => ({ ...current, rows: current.rows.map(row => row._id === giveaway._id
      ? { ...row, name: giveaway.name, status: giveaway.status, description: giveaway.description, updatedAt: giveaway.updatedAt } : row) }));
    if (giveaway.status === 'completed') {
      setView('archive');
      setSelection(giveaway._id);
    }
  }

  function created(giveaway) {
    setIndex(current => ({ ...current, rows: [giveaway, ...current.rows] }));
    setView('current');
    setSelection(giveaway._id);
    setQuery('');
    setCreating(false);
    reload();
    notify('Чернетку створено');
  }

  return <>
    <PageHeader title={t('Розіграші')} description={t('Учасники, призи, жеребкування та публікація результатів.')}>
      <BotSelect bots={bots} value={botId} onChange={id => choose(() => { setSelection(''); setBot(id); })} />
      <Button icon={Plus} variant="primary" disabled={!botId} onClick={() => choose(() => setCreating(true))}>{t('Новий розіграш')}</Button>
    </PageHeader>
    {!botId ? <Empty title={t('Спочатку створіть бота')} /> :
      <div className="feature-grid">
        <section className="panel">
          <PanelHeader title={t('Розіграші')} />
          <div className="panel-inset stack tight">
            <SectionTabs label={t('Розіграші')} values={views} value={view} onChange={next => choose(() => setView(next))} />
            <SearchField label={t('Пошук розіграшів')} value={query} onChange={setQuery} placeholder={t('Назва або опис')} />
          </div>
          {index.botId !== botId ? <p className="panel-inset" role="status">{t('Завантаження…')}</p> :
            index.error ? <div className="panel-inset" role="alert">{t(index.error)} <Button onClick={reload}>{t('Спробувати знову')}</Button></div> :
              !visible.length ? <Empty title={t(rows.length ? 'Нічого не знайдено' : view === 'archive' ? 'Архів порожній' : 'Робочий список порожній')} /> :
                <div className="vertical-list">{visible.map(item => <button type="button" key={item._id}
                  aria-pressed={selected?._id === item._id} onClick={() => choose(() => setSelection(item._id))}>
                  <Gift size={18} aria-hidden="true" />
                  <span>{item.name}<small>{date(item.createdAt)}</small></span>
                  <Status value={item.status === 'completed' ? 'active' : 'draft'}
                    label={t(item.status === 'completed' ? 'Опубліковано' : 'Чернетка')} />
                  <ChevronRight size={16} aria-hidden="true" />
                </button>)}</div>}
        </section>
        {selected && <LiveGiveawayEditor key={botId + '/' + selected._id} ref={editor} api={api}
          bot={bot} id={selected._id} notify={notify} changed={updateRow} removed={reload} />}
      </div>}
    {creating && botId && <NewGiveaway close={() => setCreating(false)} create={name =>
      api.create(botId, { name, prizes: [{ name: t('Головний приз'), placeStart: 1, placeEnd: 1 }] })}
      created={created} />}
  </>;
}

function NewGiveaway({ create, created, close }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const name = new FormData(event.currentTarget).get('name').trim();
    if (!name) {
      setError('Вкажіть назву розіграшу.');
      return;
    }
    setBusy(true);
    setError('');
    try { created(await create(name)); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  return <Modal title={t('Новий розіграш')} close={close}>
    <form onSubmit={submit} aria-busy={busy}>
      <div className="dialog-content stack tight">
        <Field label={t('Назва')}><input name="name" required maxLength={160} autoFocus /></Field>
        {error && <p role="alert">{t(error)}</p>}
      </div>
      <div className="dialog-actions">
        <Button onClick={close} disabled={busy}>{t('Скасувати')}</Button>
        <Button type="submit" variant="primary" disabled={busy}>{t('Створити')}</Button>
      </div>
    </form>
  </Modal>;
}
