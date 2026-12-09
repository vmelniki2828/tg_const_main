import React, { useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, Download, Route, Search } from 'lucide-react';
import { date, exportWorkbook, number, telegramHandle } from './data';
import { extendDaily, localSnapshotActivity, mergeSnapshotDaily, periodBounds, reportActivity, reportSheets } from './reports';
import { BotSelect, Button, DataTable, Empty, IconButton, Modal, PageHeader, PanelHeader, SectionTabs, Status } from './ui';
import { ActivityChart, timePeriods } from './Dashboard';
import { useSnapshotSummary } from './useSnapshotSummary';
import { archiveHref } from './workspace-api';

const sourceColors = ['#3159e8','#7288fa','#24a9b5','#a285ed','#e0a646'];
const tabLabels = [['sources','Джерела'],['users','Користувачі'],['activity','Активність'],['popular','Популярні блоки й кнопки'],['paths','Маршрути']];

export default function Analytics({ data, bot, bots, setBot, notify }) {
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
  const [allTime, setAllTime] = useState(true);
  const bounds = periodBounds(Number(period));
  const since = start || bounds.start, until = end || bounds.end;
  const fullDaily = Boolean(data.archive && bot && !loyaltyOnly && ['sources', 'activity'].includes(tab) &&
    until >= since && Date.parse(until) - Date.parse(since) < 366 * 86400000);
  const dailyResult = useSnapshotSummary(fullDaily, since, until, bot?.id);
  const report = useMemo(() => reportActivity(data, { botId: bot?.id, start: since, end: until, loyaltyOnly }), [data, bot?.id, since, until, loyaltyOnly]);
  if (!bot) return <><PageHeader title="Аналітика" /><Empty title="Спочатку створіть бота" /></>;
  const daily = extendDaily(report, since, until);
  const snapshotDaily = dailyResult?.summary ? extendDaily({
    daily: mergeSnapshotDaily(dailyResult.summary, localSnapshotActivity(data, since, until, bot.id)),
  }, since, until) : null;
  const total = report.participants.length;
  const people = report.list;
  const listed = people.filter(p => (!pickedSource || p.source === pickedSource) && matches(p, search));
  const shown = listed.slice((page - 1) * 10, page * 10);
  const selectedPerson = people.find(p => p.id === pickedUser);
  const exactPath = people.find(p => p.id === pathFilter);
  const paths = exactPath ? [exactPath] : pathFilter ? people.filter(p => matches(p, pathFilter)).slice(0, 10) : [];
  const allSources = [...new Set(people.map(person => person.source))];
  const bySource = report.sources.map((row, i) => ({ ...row, color: sourceColors[i % sourceColors.length] }));
  const archivePopularity = allTime && !loyaltyOnly && data.archive;
  const topRows = list => list.filter(row => row.botId === bot.id).sort((a, b) => b.count - a.count);
  const popularBlocks = archivePopularity ? topRows(data.archive.blocks) : report.blocks;
  const popularButtons = archivePopularity ? topRows(data.archive.buttons) : report.buttons;
  let mark = 0;
  const ring = bySource.map(source => {
    const from = mark;
    mark += total ? source.count / total * 100 : 0;
    return source.color + ' ' + from + '% ' + mark + '%';
  }).join(', ');

  function changeBot(id) { setBot(id); setPage(1); setPickedSource(''); setPathFilter(''); setPathQuery(''); setPickedUser(''); }
  async function download() {
    try {
      const sheets = reportSheets(report);
      if (snapshotDaily) sheets.push({
        name: 'Активність копії', labels: ['День', 'Активні', 'Старти', 'Натискання', 'Спроби', 'Ваучери'],
        rows: snapshotDaily.map(row => [row.when, row.active, row.starts, row.clicks, row.quizzes, row.vouchers]),
      });
      if (archivePopularity) sheets.push(
        { name: 'Блоки за весь архів', labels: ['Блок', 'Переходи', 'Учасники'], rows: popularBlocks.map(row => [row.title, row.count, row.people]) },
        { name: 'Кнопки за весь архів', labels: ['Кнопка', 'Натискання', 'Учасники'], rows: popularButtons.map(row => [row.title, row.count, row.people]) },
      );
      await exportWorkbook('brandbot-analytics', sheets);
      notify('Звіт завантажено');
    }
    catch { notify('Не вдалося створити звіт'); }
  }
  function showPath(id) { setPickedUser(''); setPathQuery(id); setPathFilter(id); setTab('paths'); }
  const sourceCaption = snapshotDaily ? bot.name + ' · повна копія' : data.archive ? bot.name + ' · робоча вибірка' : bot.name;
  return <>
    <PageHeader title="Аналітика" description="Джерела трафіку, активність і маршрути користувачів.">
      <BotSelect bots={bots} value={bot.id} onChange={changeBot} /><Button icon={Download} onClick={download}>Експорт Excel</Button>
    </PageHeader>
    <div className="panel analytics-filter">
      <label className="period-control"><CalendarDays size={17} /><select aria-label="Період аналітики" value={period} onChange={e => { setPeriod(e.target.value); setStart(''); setEnd(''); setPage(1); }}>
        {timePeriods.map(([value, name]) => <option value={value} key={value}>{name}</option>)}</select></label>
      <label className="date-filter">Від <input type="date" aria-label="Від дати" max={until} value={since} onChange={e => { setStart(e.target.value); setPage(1); }} /></label>
      <label className="date-filter">До <input type="date" aria-label="До дати" min={since} max={bounds.end} value={until} onChange={e => { setEnd(e.target.value); setPage(1); }} /></label>
      <label className="checkbox"><input type="checkbox" checked={loyaltyOnly} onChange={e => { setLoyaltyOnly(e.target.checked); setPage(1); }} /> Лише підписані</label>
    </div>
    <SectionTabs values={tabLabels} value={tab} onChange={setTab} label="Вкладки аналітики" />
    {tab === 'sources' && <>
      <div className="dashboard-plots">
        <ActivityChart daily={snapshotDaily || daily} caption={sourceCaption} />
        <section className="panel"><PanelHeader title="Нові користувачі за джерелами" />
          <div className="donut-layout"><div className="donut" style={{ background: total ? 'conic-gradient(' + ring + ')' : '#e9eef8' }}><span><strong>{number(total)}</strong><small>учасників</small></span></div>
            <dl className="health-list">{bySource.map(source => <div key={source.source}><dt><i style={{ background: source.color }} />{source.source}</dt><dd>{source.count}</dd></div>)}</dl></div>
        </section>
      </div>
      <section className="panel"><PanelHeader title="Порівняння джерел" />
        <DataTable label="Джерела трафіку" headings={['Джерело','Нові','Активні','Сесії','Квізи','Ваучери','']} empty={!bySource.length}>
          {bySource.map(s => <tr key={s.source}><th scope="row"><span className="table-dot" style={{ background: s.color }} />{s.source}</th>
            <td>{s.count}</td><td>{s.active}</td><td>{s.sessions}</td><td>{s.quizzes}</td><td>{s.codes}</td><td><IconButton icon={ArrowRight} label={'Користувачі · ' + s.source} onClick={() => { setPickedSource(s.source); setPage(1); setTab('users'); }} /></td></tr>)}
        </DataTable>
      </section>
    </>}
    {tab === 'users' && <section className="panel">
      <PanelHeader title="Користувачі" detail={listed.length + ' у вибірці'}>
        {data.archive && <a className="button secondary" href={archiveHref('people', bot.id, search)}>Відкрити архів</a>}
      </PanelHeader>
      <div className="table-filters"><label className="search-field"><Search size={17} /><input type="search" aria-label="Пошук користувача" placeholder="Ім’я, Telegram або ID" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></label>
        <select aria-label="Фільтр джерела" value={pickedSource} onChange={e => { setPickedSource(e.target.value); setPage(1); }}><option value="">Усі джерела залучення</option>{allSources.map(source => <option key={source}>{source}</option>)}</select></div>
      <DataTable label="Користувачі" headings={['Користувач','Джерело залучення','Канал','Остання активність','']} empty={!shown.length}>
        {shown.map(p => <tr key={p.id}><th scope="row">{p.name}<small className="table-sub">{telegramHandle(p.handle)}</small></th><td>{p.source}</td>
          <td><Status value={p.subscribed ? 'active' : 'draft'} label={p.subscribed ? 'Підписаний' : 'Не підписаний'} /></td><td>{date(p.lastSeen)}</td>
          <td><IconButton icon={ArrowRight} label={'Деталі · ' + p.name} onClick={() => setPickedUser(p.id)} /></td></tr>)}
      </DataTable>
      {listed.length > 10 && <div className="panel-inset row-actions"><Button disabled={page === 1} onClick={() => setPage(page - 1)}>Назад</Button>
        <span className="muted">{page} / {Math.ceil(listed.length / 10)}</span><Button disabled={page * 10 >= listed.length} onClick={() => setPage(page + 1)}>Далі</Button></div>}
    </section>}
    {tab === 'activity' && <div className="stack"><ActivityChart daily={snapshotDaily || daily} title="Динаміка активності" caption={sourceCaption} />
      <section className="panel"><PanelHeader title="За днями" detail={snapshotDaily ? 'Повна копія' : undefined} /><DataTable label="Активність за днями" headings={['День',...(!snapshotDaily ? ['Нові учасники'] : []),'Активні','Старти','Натискання','Квізи','Ваучери']} empty={!daily.length}>
        {[...(snapshotDaily || daily)].reverse().map(item => <tr key={item.when}><th scope="row">{date(item.when)}</th>{!snapshotDaily && <td>{item.joined}</td>}<td>{item.active}</td><td>{item.starts}</td><td>{item.clicks}</td><td>{item.quizzes}</td><td>{item.vouchers}</td></tr>)}
      </DataTable></section></div>}
    {tab === 'popular' && <>
      {data.archive && !loyaltyOnly && <label className="checkbox"><input type="checkbox" checked={allTime} onChange={e => setAllTime(e.target.checked)} /> Увесь період імпорту</label>}
      <div className="dashboard-plots">
        <Popularity title="Популярні блоки" label="Переходи" rows={popularBlocks} />
        <Popularity title="Популярні кнопки" label="Натискання" rows={popularButtons} />
      </div>
    </>}
    {tab === 'paths' && <section className="panel"><PanelHeader title="Маршрути" detail="Записані переходи й дії користувачів за обрані дати.">
      {data.archive && <a className="button secondary" href={archiveHref('activity', bot.id, /^\d+$/.test(pathFilter) ? pathFilter : '')}>Пошук в архіві</a>}
    </PanelHeader>
      <form className="table-filters" onSubmit={e => { e.preventDefault(); setPathFilter(pathQuery.trim()); }}>
        <label className="search-field"><Route size={17} /><input type="search" aria-label="Пошук маршруту" placeholder="ID, Telegram або ім’я" value={pathQuery} onChange={e => setPathQuery(e.target.value)} /></label>
        <Button type="submit" variant="primary">Знайти</Button>
      </form>
      {paths.length ? <div className="panel-inset stack">{paths.map(person => <PersonPath key={person.id} person={person}
        events={report.events.filter(event => event.personId === person.id)} bot={bot} />)}</div> :
        <Empty title={pathFilter ? 'Користувачів не знайдено' : 'Введіть ім’я, Telegram або ID'} />}
    </section>}
    {selectedPerson && <Modal title={selectedPerson.name} detail={telegramHandle(selectedPerson.handle)} close={() => setPickedUser('')}>
      <div className="dialog-content detail-list"><div><span>Telegram ID</span><strong>{selectedPerson.id}</strong></div><div><span>Джерело</span><strong>{selectedPerson.source}</strong></div>
        <div><span>Перша взаємодія</span><strong>{date(selectedPerson.joined)}</strong></div>
        <div><span>Сесії за період</span><strong>{selectedPerson.periodStats.sessions}</strong></div>
        <div><span>Активний час</span><strong>{selectedPerson.periodStats.seconds} с</strong></div>
        <div><span>Спроби квізів</span><strong>{selectedPerson.periodStats.quizzes}</strong></div>
        <div><span>Видані ваучери</span><strong>{selectedPerson.periodStats.vouchers}</strong></div></div>
      <div className="dialog-actions">{data.archive && /^\d+$/.test(selectedPerson.id) ?
        <a className="button secondary" href={archiveHref('activity', bot.id, selectedPerson.id)}><Route size={17} />Повний маршрут</a> :
        <Button icon={Route} onClick={() => showPath(selectedPerson.id)}>Переглянути маршрут</Button>}</div>
    </Modal>}
  </>;
}

function matches(person, search) {
  return [person.name, person.handle, person.id].join(' ').toLowerCase().includes(search.trim().toLowerCase());
}

function Popularity({ title, label, rows }) {
  return <section className="panel"><PanelHeader title={title} />
    <DataTable label={title} headings={['Назва', label, 'Учасники']} empty={!rows.length}>
      {rows.map(item => <tr key={JSON.stringify([item.botId,item.blockId,item.id])}><th scope="row">{item.title}</th><td>{item.count}</td><td>{item.people}</td></tr>)}
    </DataTable>
  </section>;
}

function PersonPath({ person, events, bot }) {
  const label = { start: 'Старт', click: 'Натискання', enter: 'Перехід', answer: 'Відповідь' };
  return <div className="path-person"><strong>{person.name}</strong><small>{telegramHandle(person.handle)}</small>
    {events.length ? <ol className="path-list">{events.map(event => <li key={event.id}><span>{label[event.type]} · {event.buttonTitle ||
      event.blockTitle || bot.blocks.find(block => block.id === event.blockId)?.title || 'Архівний блок'}</span>
      <small>{new Date(event.when).toLocaleString('uk-UA')}</small></li>)}</ol> : <p className="muted">За цей період подій немає.</p>}
  </div>;
}
