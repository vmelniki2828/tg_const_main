import { locale, t } from './i18n.js';
import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { date, number, telegramHandle } from './data';
import { Button, DataTable, Empty, Field, IconButton, PageHeader, PanelHeader, SectionTabs, Status } from './ui';
import { archiveHref, loadArchive } from './workspace-api';
import AttemptDetails from './AttemptDetails';

const dash = '—';
const eventLabels = { start: 'Старт', click: 'Натискання', enter: 'Перехід', answer: 'Відповідь' };
const recordName = row => row.name || row.personId || dash;
const renderPerson = row => <>{recordName(row)}{row.handle && <small className="table-sub">{telegramHandle(row.handle)}</small>}</>;
const renderAttempt = row => [
  renderPerson(row), row.blockId || dash, date(row.when),
  <Status value={row.success ? 'active' : 'draft'} label={row.success ? t("Успішно") : t("Не пройдено")} />,
  Number.isFinite(row.score) ? row.score + '%' : dash,
];
const renderCode = row => [
  <code>{row.code}</code>, t(row.scope) || dash,
  <Status value={row.used || row.usedBy ? 'active' : 'draft'} label={row.used || row.usedBy ? t("Видано") : t("Доступний")} />,
  row.usedBy || dash, date(row.when),
];
const resultColumns = ['Учасник', 'Блок', 'Дата', 'Результат', 'Бал'];
const codeColumns = ['Код', 'Період або блок', 'Статус', 'Telegram ID', 'Дата'];

const collections = {
  people: {
    title: 'Учасники', search: 'Ім’я, Telegram або ID',
    headings: ['Учасник', 'Telegram ID', 'Джерело', 'Остання активність', 'Маршрут'],
    cells: row => [renderPerson(row), row.id, t(row.source) || dash, date(row.lastSeen),
      row.botId && /^\d+$/.test(row.id) ? <a href={archiveHref('activity', row.botId, row.id)}>{t("Відкрити маршрут")}</a> : dash],
  },
  attempts: { title: 'Квізи', search: 'Telegram ID або ID блоку', headings: resultColumns, cells: renderAttempt, details: true },
  trivia: { title: 'Вікторини', search: 'Telegram ID або ID блоку', headings: resultColumns, cells: renderAttempt, details: true },
  codes: { title: 'Ваучери квізів', search: 'Код або Telegram ID', headings: codeColumns, cells: renderCode },
  loyalty: { title: 'Ваучери лояльності', search: 'Код або Telegram ID', headings: codeColumns, cells: renderCode },
  activity: {
    title: 'Маршрути', search: 'Telegram ID', headings: ['Дата', 'Telegram ID', 'Подія', 'Блок', 'Кнопка'],
    cells: row => [dateTime(row.when), row.personId || dash, t(eventLabels[row.type]) || row.type || dash,
      row.blockTitle || row.blockId || dash, row.buttonTitle || row.buttonId || dash],
  },
};
const tabs = Object.entries(collections).map(([key, { title }]) => [key, title]);

function dateTime(value) {
  const parsed = new Date(value || NaN);
  return Number.isFinite(parsed.getTime()) ? parsed.toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'medium' }) : dash;
}

function filtersFromQuery(query) {
  const options = new URLSearchParams(query);
  const collection = options.get('collection');
  return { collection: Object.hasOwn(collections, collection) ? collection : 'people',
    botId: options.get('botId') || '', q: options.get('q') || '', scope: options.get('scope') || '', page: 1 };
}

function loadable({ collection, botId, q }) {
  return collection !== 'activity' || (Boolean(botId) && /^\d+$/.test(q) && Number.isSafeInteger(Number(q)));
}

function useArchivePage(filters, retry) {
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!loadable(filters)) return;
    const controller = new AbortController();
    loadArchive(filters, controller.signal).then(result => {
      if (!controller.signal.aborted) setState({ filters, retry, result });
    }).catch(() => {
      if (!controller.signal.aborted) setState({ filters, retry, error: true });
    });
    return () => controller.abort();
  }, [filters, retry]);
  if (state?.filters === filters && state.retry === retry) return state;
  const sameSearch = state?.result && ['collection', 'botId', 'q', 'scope'].every(key => state.filters[key] === filters[key]);
  return sameSearch ? { ...state, loading: true } : null;
}

function ArchiveResults({ bots, filters, state, onPage, retry, openAttempt }) {
  const config = collections[filters.collection];
  if (!loadable(filters)) return <Empty title={t("Оберіть бота й введіть Telegram ID")} description={t("Так можна знайти маршрут конкретного учасника.")} />;
  if (!state) return <p className="panel-inset muted" role="status">{t("Завантажуємо записи…")}</p>;
  if (state.error) return <div className="panel-inset stack tight">
    <p role="alert">{t("Не вдалося завантажити архів. Спробуйте знову або уточніть фільтр.")}</p>
    <Button onClick={retry}>{t("Спробувати ще раз")}</Button>
  </div>;

  const { items, total, page, pageSize } = state.result;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const previousDisabled = state.loading || page === 1;
  const nextDisabled = state.loading || page === lastPage;
  const labels = new Map(bots.map(bot => [bot.id, bot.name]));
  const headings = [...config.headings, t("Бот"), ...(config.details ? [''] : [])];
  return <>
    <p className="panel-inset muted" role="status">{state.loading ? t("Завантажуємо записи…") : t("Записів: ") + number(total)}</p>
    <DataTable label={t(config.title)} headings={headings} empty={!items.length}>
      {items.map(row => {
        const [first, ...remaining] = config.cells(row);
        return <tr key={row.recordId}>
          <th scope="row">{first}</th>
          {remaining.map((cell, index) => <td key={index}>{cell}</td>)}
          <td>{labels.get(row.botId) || row.botId || dash}</td>
          {config.details && <td><IconButton icon={ChevronRight} label={t("Деталі · ") + recordName(row)} onClick={() => openAttempt(row)} /></td>}
        </tr>;
      })}
    </DataTable>
    {lastPage > 1 && <nav className="panel-inset row-actions" aria-label={t("Сторінки архіву")}>
      <Button icon={ChevronLeft} aria-disabled={previousDisabled} onClick={() => { if (!previousDisabled) onPage(page - 1); }}>{t("Назад")}</Button>
      <span className="muted">{t("Сторінка {page} з {total}", { page: number(page), total: number(lastPage) })}</span>
      <Button icon={ChevronRight} aria-disabled={nextDisabled} onClick={() => { if (!nextDisabled) onPage(page + 1); }}>{t("Далі")}</Button>
    </nav>}
  </>;
}

export default function Archive({ bots, query }) {
  const [filters, setFilters] = useState(() => filtersFromQuery(query));
  const [input, setInput] = useState(filters.q);
  const [retry, setRetry] = useState(0);
  const [attempt, setAttempt] = useState(null);
  const state = useArchivePage(filters, retry);
  const config = collections[filters.collection];
  const routeSearch = filters.collection === 'activity';

  function apply(patch) {
    setFilters(old => {
      const next = { ...old, page: 1, ...patch };
      return Object.keys(next).every(key => old[key] === next[key]) ? old : next;
    });
  }

  return <>
    <PageHeader title={t("Архів даних")} description={t("Історичні записи з локальної копії бази.")} />
    <section className="panel">
      <PanelHeader title={t(config.title)} />
      <div className="panel-inset">
        <SectionTabs label={t("Колекція архіву")} values={tabs} value={filters.collection} onChange={collection => {
          setInput('');
          apply({ collection, q: '', scope: '' });
        }} />
      </div>
      <form className="table-filters archive-filters" onSubmit={event => { event.preventDefault(); apply({ q: input.trim() }); }}>
        <Field label={t("Бот")}><select value={filters.botId} onChange={event => apply({ botId: event.target.value, scope: '' })}>
          <option value="">{routeSearch ? t("Оберіть бота") : t("Усі боти")}</option>
          {filters.botId && !bots.some(bot => bot.id === filters.botId) && <option value={filters.botId}>{filters.botId}</option>}
          {bots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
        </select></Field>
        <Field label={t(config.search)}><input type="search" value={input} inputMode={routeSearch ? 'numeric' : undefined}
          maxLength={100} onChange={event => setInput(event.target.value)} /></Field>
        <Button type="submit" icon={Search}>{t("Знайти")}</Button>
        {filters.scope && <Button onClick={() => apply({ scope: '' })}>{t("Прибрати фільтр блоку або періоду")}</Button>}
      </form>
      <ArchiveResults bots={bots} filters={filters} state={state} retry={() => setRetry(count => count + 1)}
        onPage={page => apply({ page })} openAttempt={setAttempt} />
    </section>
    {attempt && <AttemptDetails attempt={attempt} close={() => setAttempt(null)} />}
  </>;
}
