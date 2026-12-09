import { locale, t } from './i18n.js';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, Download, Route, Search } from 'lucide-react';
import { date, exportWorkbook, number, telegramHandle } from './data';
import { extendDaily, localSnapshotActivity, mergeSnapshotDaily, periodBounds, reportActivity, reportSheets } from './reports';
import { BotSelect, Button, DataTable, Empty, IconButton, Modal, PageHeader, PanelHeader, SectionTabs, Status } from './ui';
import { ActivityChart, timePeriods } from './Dashboard';
import { useSnapshotSummary } from './useSnapshotSummary';
import { archiveHref } from './workspace-api';
import { archivedCampaign } from './campaign-archive.js';
import { useLiveResource } from './live-resource.js';
import { loadBotReport } from './report-api.js';

const sourceColors = ['#3159e8','#7288fa','#24a9b5','#a285ed','#e0a646'];
const tabLabels = [['sources','Джерела'],['users','Користувачі'],['activity','Активність'],['popular','Популярні блоки й кнопки'],['paths','Маршрути']];
const emptyReport = { daily: [], participants: [], list: [], sources: [], blocks: [], buttons: [], events: [] };

function useBotReport(botId, tab, query) {
  const load = useCallback(signal => botId ? loadBotReport(botId, tab, query, signal) : Promise.resolve(null),
    [botId, tab, query]);
  return useLiveResource(load);
}

function LoadStatus({ resource }) {
  if (resource.error) return <div className="panel-inset" role="alert">
    <p>{t(resource.error.message)}</p><Button onClick={resource.reload}>{t('Спробувати знову')}</Button>
  </div>;
  if (!resource.data) return <p className="panel-inset" role="status">{t('Завантажуємо…')}</p>;
  return null;
}

export default function Analytics({ data, bot, bots, setBot, notify, live = false }) {
  const [tab, setTab] = useState('sources');
  const [period, setPeriod] = useState('30');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [search, setSearch] = useState('');
  const [loyaltyOnly, setLoyaltyOnly] = useState(false);
  const [pickedSource, setPickedSource] = useState('');
  const [pickedUser, setPickedUser] = useState('');
  const [page, setPage] = useState(1);
  const [pathQuery, setPathQuery] = useState('');
  const [pathFilter, setPathFilter] = useState('');
  const [pathPerson, setPathPerson] = useState(null);
  const [allTime, setAllTime] = useState(true);
  const [querySearch, setQuerySearch] = useState('');
  useEffect(() => {
    if (!live) return;
    const timer = setTimeout(() => setQuerySearch(search), 300);
    return () => clearTimeout(timer);
  }, [live, search]);
  const bounds = periodBounds(Number(period));
  const since = start || bounds.start, until = end || bounds.end;
  const fullDaily = Boolean(data.archive && bot && !loyaltyOnly && ['sources', 'activity'].includes(tab) &&
    until >= since && Date.parse(until) - Date.parse(since) < 366 * 86400000);
  const dailyResult = useSnapshotSummary(fullDaily, since, until, bot?.id);
  const displayLocale = locale();
  const report = useMemo(() => live ? emptyReport : reportActivity(data, { botId: bot?.id, start: since, end: until, loyaltyOnly }),
    [live, data, bot?.id, since, until, loyaltyOnly, displayLocale]);
  const liveId = live ? bot?.id : null;
  const range = { start: since, end: until, members: loyaltyOnly ? '1' : '0' };
  const dailyResource = useBotReport(['activity', 'sources'].includes(tab) ? liveId : null, 'activity', new URLSearchParams(range).toString());
  const sourcesResource = useBotReport(['sources', 'users'].includes(tab) ? liveId : null, 'sources', new URLSearchParams(range).toString());
  const userResource = useBotReport(tab === 'users' ? liveId : null, 'users', new URLSearchParams({
    ...range, page, source: pickedSource, search: querySearch,
  }).toString());
  const popularityResource = useBotReport(tab === 'popular' ? liveId : null, 'popular', '');
  const pathResults = useBotReport(tab === 'paths' && pathFilter && !pathPerson ? liveId : null,
    'users', new URLSearchParams({ ...range, search: pathFilter, history: '1' }).toString());
  const navigation = useBotReport(tab === 'paths' && pathPerson ? liveId : null,
    'paths/' + encodeURIComponent(pathPerson?.id ?? ''), new URLSearchParams(range).toString());
  if (!bot) return <><PageHeader title={t("Аналітика")} /><Empty title={t("Спочатку створіть бота")} /></>;
  const daily = extendDaily(live ? dailyResource.data || emptyReport : report, since, until);
  const snapshotDaily = dailyResult?.summary ? extendDaily({
    daily: mergeSnapshotDaily(dailyResult.summary, localSnapshotActivity(data, since, until, bot.id)),
  }, since, until) : null;
  const sourceRows = live ? sourcesResource.data?.sources ?? [] : report.sources;
  const total = live ? sourceRows.reduce((sum, row) => sum + row.count, 0) : report.participants.length;
  const people = live ? userResource.data?.users ?? [] : report.list;
  const listed = live ? people : people.filter(p => (!pickedSource || p.source === pickedSource) && matches(p, search));
  const shown = live ? people : listed.slice((page - 1) * 10, page * 10);
  const userCount = live ? userResource.data?.total ?? 0 : listed.length;
  const pageSize = live ? userResource.data?.pageSize ?? 30 : 10;
  const selectedPerson = people.find(p => p.id === pickedUser);
  const exactPath = people.find(p => p.id === pathFilter);
  const paths = exactPath ? [exactPath] : pathFilter ? people.filter(p => matches(p, pathFilter)).slice(0, 10) : [];
  const allSources = [...new Set(live ? [...sourceRows.map(row => row.source), pickedSource].filter(Boolean) : people.map(person => person.source))];
  const bySource = sourceRows.map((row, i) => ({ ...row, color: sourceColors[i % sourceColors.length] }));
  const archivePopularity = allTime && !loyaltyOnly && data.archive;
  const topRows = list => list.filter(row => row.botId === bot.id).sort((a, b) => b.count - a.count);
  const popularBlocks = live ? popularityResource.data?.blocks ?? [] : archivePopularity ? topRows(data.archive.blocks) : report.blocks;
  const popularButtons = live ? popularityResource.data?.buttons ?? [] : archivePopularity ? topRows(data.archive.buttons) : report.buttons;
  const resource = { sources: sourcesResource, users: userResource, activity: dailyResource, popular: popularityResource,
    paths: pathPerson ? navigation : pathResults }[tab];
  let mark = 0;
  const ring = bySource.map(source => {
    const from = mark;
    mark += total ? source.count / total * 100 : 0;
    return source.color + ' ' + from + '% ' + mark + '%';
  }).join(', ');

  function changeBot(id) { setBot(id); setPage(1); setPickedSource(''); setPathFilter(''); setPathQuery(''); setPickedUser(''); setPathPerson(null); }
  async function download() {
    try {
      const sheets = live ? liveSheets(tab, { daily: dailyResource.data ? daily : null, bySource, people,
        popularBlocks, popularButtons, events: navigation.data?.events }) : reportSheets(report);
      if (snapshotDaily) sheets.push({
        name: t("Активність копії"), labels: [t("День"), t("Активні"), t("Старти"), t("Натискання"), t("Спроби"), t("Ваучери")],
        rows: snapshotDaily.map(row => [row.when, row.active, row.starts, row.clicks, row.quizzes, row.vouchers]),
      });
      if (archivePopularity) sheets.push(
        { name: t("Блоки за весь архів"), labels: [t("Блок"), t("Переходи"), t("Учасники")], rows: popularBlocks.map(row => [row.title, row.count, row.people]) },
        { name: t("Кнопки за весь архів"), labels: [t("Кнопка"), t("Натискання"), t("Учасники")], rows: popularButtons.map(row => [row.title, row.count, row.people]) },
      );
      await exportWorkbook('brandbot-analytics', sheets);
      notify("Звіт завантажено");
    }
    catch { notify("Не вдалося створити звіт"); }
  }
  function showPath(id) {
    if (live) setPathPerson(people.find(person => person.id === id));
    setPickedUser(''); setPathQuery(id); setPathFilter(id); setTab('paths');
  }
  const sourceCaption = snapshotDaily ? bot.name + t(" · повна копія") : data.archive ? bot.name + t(" · робоча вибірка") : bot.name;
  return <>
    <PageHeader title={t("Аналітика")} description={t("Джерела трафіку, активність і маршрути користувачів.")}>
      <BotSelect bots={bots} value={bot.id} onChange={changeBot} />
      <Button icon={Download} disabled={live && (!resource.data || (tab === 'paths' && !pathPerson))} onClick={download}>
        {t(live && tab === 'users' ? 'Експорт сторінки' : 'Експорт Excel')}
      </Button>
    </PageHeader>
    <div className="panel analytics-filter">
      <label className="period-control"><CalendarDays size={17} /><select aria-label={t("Період аналітики")} value={period} onChange={e => { setPeriod(e.target.value); setStart(''); setEnd(''); setPage(1); }}>
        {timePeriods.map(([value, name]) => <option value={value} key={value}>{t(name)}</option>)}</select></label>
      <label className="date-filter">{t("Від")} <input type="date" aria-label={t("Від дати")} max={until} value={since} onChange={e => { setStart(e.target.value); setPage(1); }} /></label>
      <label className="date-filter">{t("До")} <input type="date" aria-label={t("До дати")} min={since} max={bounds.end} value={until} onChange={e => { setEnd(e.target.value); setPage(1); }} /></label>
      {(!live || tab !== 'popular') && <label className="checkbox"><input type="checkbox" checked={loyaltyOnly}
        onChange={e => { setLoyaltyOnly(e.target.checked); setPage(1); }} /> {t("Лише підписані")}</label>}
    </div>
    <SectionTabs values={tabLabels} value={tab} onChange={setTab} label={t("Вкладки аналітики")} />
    {live && tab !== 'paths' && <LoadStatus resource={resource} />}
    {tab === 'sources' && (!live || sourcesResource.data) && <>
      <div className="dashboard-plots">
        {live && !dailyResource.data ? <LoadStatus resource={dailyResource} />
          : <ActivityChart daily={snapshotDaily || daily} caption={sourceCaption} />}
        <section className="panel"><PanelHeader title={t("Нові користувачі за джерелами")} />
          <div className="donut-layout"><div className="donut" style={{ background: total ? 'conic-gradient(' + ring + ')' : '#e9eef8' }}><span><strong>{number(total)}</strong><small>{t("учасників")}</small></span></div>
            <dl className="health-list">{bySource.map(source => <div key={t(source.source)}><dt><i style={{ background: source.color }} />{t(source.source)}</dt><dd>{source.count}</dd></div>)}</dl></div>
        </section>
      </div>
      <section className="panel"><PanelHeader title={t("Порівняння джерел")} />
        <DataTable label={t("Джерела трафіку")} headings={[t("Джерело"),t("Нові"),t("Активні"),t("Сесії"),t("Квізи"),t("Ваучери"),'']} empty={!bySource.length}>
          {bySource.map(s => <tr key={t(s.source)}><th scope="row"><span className="table-dot" style={{ background: s.color }} />{t(s.source)}</th>
            <td>{s.count}</td><td>{s.active}</td><td>{s.sessions}</td><td>{s.quizzes}</td><td>{s.codes}</td><td><IconButton icon={ArrowRight} label={t("Користувачі · ") + t(s.source)} onClick={() => { setPickedSource(s.source); setPage(1); setTab('users'); }} /></td></tr>)}
        </DataTable>
      </section>
    </>}
    {tab === 'users' && <section className="panel">
      <PanelHeader title={t("Користувачі")} detail={userCount + t(" у вибірці")}>
        {data.archive && <a className="button secondary" href={archiveHref('people', bot.id, search)}>{t("Відкрити архів")}</a>}
      </PanelHeader>
      <div className="table-filters"><label className="search-field"><Search size={17} /><input type="search" maxLength={120} aria-label={t("Пошук користувача")} placeholder={t("Ім’я, Telegram або ID")} value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></label>
        <select aria-label={t("Фільтр джерела")} value={pickedSource} onChange={e => { setPickedSource(e.target.value); setPage(1); }}><option value="">{t("Усі джерела залучення")}</option>{allSources.map(source => <option key={source} value={source}>{t(source)}</option>)}</select></div>
      {(!live || userResource.data) && <DataTable label={t("Користувачі")} headings={[t("Користувач"),t("Джерело залучення"),t("Канал"),t("Остання активність"),'']} empty={!shown.length}>
        {shown.map(p => <tr key={p.id}><th scope="row">{p.name}<small className="table-sub">{telegramHandle(p.handle)}</small></th><td>{t(p.source)}</td>
          <td><Status value={p.subscribed ? 'active' : 'draft'} label={p.subscribed ? t("Підписаний") : t("Не підписаний")} /></td><td>{date(p.lastSeen)}</td>
          <td><IconButton icon={ArrowRight} label={t("Деталі · ") + p.name} onClick={() => setPickedUser(p.id)} /></td></tr>)}
      </DataTable>}
      {(userCount > pageSize || page > 1) && <div className="panel-inset row-actions"><Button disabled={page === 1} onClick={() => setPage(page - 1)}>{t("Назад")}</Button>
        <span className="muted">{page} / {Math.max(page, Math.ceil(userCount / pageSize))}</span><Button disabled={page * pageSize >= userCount} onClick={() => setPage(page + 1)}>{t("Далі")}</Button></div>}
    </section>}
    {tab === 'activity' && (!live || dailyResource.data) && <div className="stack"><ActivityChart daily={snapshotDaily || daily} title={t("Динаміка активності")} caption={sourceCaption} />
      <section className="panel"><PanelHeader title={t("За днями")} detail={snapshotDaily ? t("Повна копія") : undefined} /><DataTable label={t("Активність за днями")} headings={[t("День"),...(!snapshotDaily && !live ? [t("Нові учасники")] : []),t("Активні"),t("Старти"),t("Натискання"),t("Квізи"),t("Ваучери")]} empty={!daily.length}>
        {[...(snapshotDaily || daily)].reverse().map(item => <tr key={item.when}><th scope="row">{date(item.when)}</th>{!snapshotDaily && !live && <td>{item.joined}</td>}<td>{item.active}</td><td>{live && loyaltyOnly ? '—' : item.starts}</td><td>{live && loyaltyOnly ? '—' : item.clicks}</td><td>{item.quizzes}</td><td>{item.vouchers}</td></tr>)}
      </DataTable></section></div>}
    {tab === 'popular' && (!live || popularityResource.data) && <>
      {live && <p className="muted">{t('За весь час')}</p>}
      {data.archive && !loyaltyOnly && <label className="checkbox"><input type="checkbox" checked={allTime} onChange={e => setAllTime(e.target.checked)} /> {t("Увесь період імпорту")}</label>}
      <div className="dashboard-plots">
        <Popularity title={t("Популярні блоки")} label={t("Переходи")} rows={popularBlocks} />
        <Popularity title={t("Популярні кнопки")} label={t("Натискання")} rows={popularButtons} />
      </div>
    </>}
    {tab === 'paths' && <section className="panel"><PanelHeader title={t("Маршрути")} detail={t("Записані переходи й дії користувачів за обрані дати.")}>
      {data.archive && <a className="button secondary" href={archiveHref('activity', bot.id, /^\d+$/.test(pathFilter) ? pathFilter : '')}>{t("Пошук в архіві")}</a>}
    </PanelHeader>
      <form className="table-filters" onSubmit={e => { e.preventDefault(); setPathPerson(null); setPathFilter(pathQuery.trim()); }}>
        <label className="search-field"><Route size={17} /><input type="search" maxLength={120} aria-label={t("Пошук маршруту")} placeholder={t("ID, Telegram або ім’я")} value={pathQuery} onChange={e => setPathQuery(e.target.value)} /></label>
        <Button type="submit" variant="primary">{t("Знайти")}</Button>
      </form>
      {live && pathFilter ? <LivePath resource={resource} selected={pathPerson} select={setPathPerson} />
        : paths.length ? <div className="panel-inset stack">{paths.map(person => <PersonPath key={person.id} person={person}
        events={report.events.filter(event => event.personId === person.id)} bot={bot} />)}</div> :
        <Empty title={pathFilter ? t("Користувачів не знайдено") : t("Введіть ім’я, Telegram або ID")} />}
    </section>}
    {selectedPerson && <Modal title={selectedPerson.name} detail={telegramHandle(selectedPerson.handle)} close={() => setPickedUser('')}>
      <div className="dialog-content detail-list"><div><span>{t("Telegram ID")}</span><strong>{selectedPerson.id}</strong></div><div><span>{t("Джерело")}</span><strong>{t(selectedPerson.source)}</strong></div>
        <div><span>{t("Перша взаємодія")}</span><strong>{date(selectedPerson.joined)}</strong></div>
        {live ? <div><span>{t('Остання активність')}</span><strong>{date(selectedPerson.lastSeen)}</strong></div> : <>
        <div><span>{t("Сесії за період")}</span><strong>{selectedPerson.periodStats.sessions}</strong></div>
        <div><span>{t("Активний час")}</span><strong>{selectedPerson.periodStats.seconds} {t("с")}</strong></div>
        <div><span>{t("Спроби квізів")}</span><strong>{selectedPerson.periodStats.quizzes}</strong></div>
        <div><span>{t("Видані ваучери")}</span><strong>{selectedPerson.periodStats.vouchers}</strong></div></>}</div>
      <div className="dialog-actions">{data.archive && /^\d+$/.test(selectedPerson.id) ?
        <a className="button secondary" href={archiveHref('activity', bot.id, selectedPerson.id)}><Route size={17} />{t("Повний маршрут")}</a> :
        <Button icon={Route} onClick={() => showPath(selectedPerson.id)}>{t("Переглянути маршрут")}</Button>}</div>
    </Modal>}
  </>;
}

function LivePath({ resource, selected, select }) {
  if (!resource.data) return <LoadStatus resource={resource} />;
  if (!selected) return resource.data.users.length ? <div className="vertical-list">
    {resource.data.users.map(person => <button key={person.id} type="button" onClick={() => select(person)}>
      <Route size={16} aria-hidden="true" /><span>{person.name}<small>{telegramHandle(person.handle) || person.id}</small></span>
    </button>)}
  </div> : <Empty title={t('Користувачів не знайдено')} />;
  return <div className="panel-inset">
    <PanelHeader title={selected.name} detail={telegramHandle(selected.handle) || selected.id}>
      <Button onClick={() => select(null)}>{t('Назад')}</Button>
    </PanelHeader>
    {resource.data.truncated && <p className="muted">{t('Показано останні 100 подій')}</p>}
    {!resource.data.events.length ? <Empty title={t('За цей період подій немає.')} /> : <ol className="path-list">
      {resource.data.events.map(event => <li key={event.id}>
        <span>{t(event.type === 'exit' ? 'Вихід' : 'Перехід')} · {event.block}{event.button ? ' · ' + event.button : ''}</span>
        <small>{new Date(event.when).toLocaleString(locale())}</small>
      </li>)}
    </ol>}
  </div>;
}

function liveSheets(tab, { daily, bySource, people, popularBlocks, popularButtons, events }) {
  const sheet = (name, labels, rows) => ({ name: t(name), labels: labels.map(label => t(label)), rows });
  const activity = () => sheet('За днями', ['День', 'Активні', 'Старти', 'Натискання', 'Квізи', 'Ваучери'],
    daily.map(row => [row.when, row.active, row.starts, row.clicks, row.quizzes, row.vouchers]));
  if (tab === 'activity') return [activity()];
  if (tab === 'sources') return [sheet('Джерела', ['Джерело', 'Нові', 'Активні', 'Сесії', 'Квізи', 'Ваучери'],
    bySource.map(row => [t(row.source), row.count, row.active, row.sessions, row.quizzes, row.codes])), ...(daily ? [activity()] : [])];
  if (tab === 'users') return [sheet('Користувачі', ['Telegram ID', 'Ім’я', 'Telegram', 'Джерело', 'Перша взаємодія'],
    people.map(row => [row.id, row.name, row.handle, t(row.source), row.joined]))];
  if (tab === 'popular') return [
    sheet('Популярні блоки', ['Блок', 'Переходи', 'Учасники'], popularBlocks.map(row => [row.title, row.count, row.people])),
    sheet('Популярні кнопки', ['Кнопка', 'Натискання', 'Учасники'], popularButtons.map(row => [row.title, row.count, row.people])),
  ];
  return [sheet('Маршрути', ['Сесія', 'Подія', 'Блок', 'Кнопка', 'Дата'],
    (events ?? []).map(event => [event.session, t(event.type === 'exit' ? 'Вихід' : 'Перехід'), event.block, event.button, event.when]))];
}

function matches(person, search) {
  return [person.name, person.handle, person.id].join(' ').toLowerCase().includes(search.trim().toLowerCase());
}

function Popularity({ title, label, rows }) {
  return <section className="panel"><PanelHeader title={title} />
    <DataTable label={title} headings={[t("Назва"), label, t("Учасники")]} empty={!rows.length}>
      {rows.map(item => <tr key={JSON.stringify([item.botId,item.blockId,item.id])}><th scope="row">{item.title}</th><td>{item.count}</td><td>{item.people}</td></tr>)}
    </DataTable>
  </section>;
}

function PersonPath({ person, events, bot }) {
  const label = { start: t("Старт"), click: t("Натискання"), enter: t("Перехід"), answer: t("Відповідь") };
  return <div className="path-person"><strong>{person.name}</strong><small>{telegramHandle(person.handle)}</small>
    {events.length ? <ol className="path-list">{events.map(event => <li key={event.id}><span>{label[event.type]} · {event.buttonTitle ||
      event.blockTitle || bot.blocks.find(block => block.id === event.blockId)?.title ||
      archivedCampaign(bot, event.blockId)?.block.title || t("Архівний блок")}</span>
      <small>{new Date(event.when).toLocaleString(locale())}</small></li>)}</ol> : <p className="muted">{t("За цей період подій немає.")}</p>}
  </div>;
}
