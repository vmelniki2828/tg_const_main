import React from 'react';
import { Activity, Bot, CalendarDays, CircleCheck, Download, Ellipsis, Gift, Plus, Trophy, UsersRound } from 'lucide-react';
import { date, exportWorkbook, number, telegramHandle } from './data';
import { extendDaily, localSnapshotActivity, mergeSnapshotDaily, periodBounds, reportActivity, reportSheets } from './reports';
import { BotMark, Button, DataTable, IconButton, LinkAction, PageHeader, PanelHeader, Status } from './ui';
import { useSnapshotSummary } from './useSnapshotSummary';

export const timePeriods = [['7', 'Останні 7 днів'], ['14', 'Останні 14 днів'], ['30', 'Останні 30 днів']];

const Chart = React.lazy(() => import('./ActivityChart'));

export function ActivityChart(props) {
  return <React.Suspense fallback={<section className="panel chart-panel" aria-busy="true">
    <PanelHeader title={props.title || 'Активність аудиторії'} detail={props.caption} />
    <div className="chart-figure" />
  </section>}><Chart {...props} /></React.Suspense>;
}

export function BotTable({ list, open, onActions }) {
  return <DataTable label="Список ботів" headings={['Бот', 'Статус', 'Аудиторія', 'Оновлено', '']} empty={!list.length}>
    {list.map(bot => <tr key={bot.id}>
      <th scope="row"><button className="table-bot" type="button" onClick={() => open(bot.id)}><BotMark bot={bot} />
        <span><strong>{bot.name}</strong><small>{telegramHandle(bot.handle) || bot.id}</small></span></button></th>
      <td><Status value={bot.status} /></td>
      <td className="numeric">{number(bot.users)}</td>
      <td className="muted">{date(bot.updated)}</td>
      <td><IconButton icon={Ellipsis} label={'Дії для ' + bot.name} onClick={() => onActions(bot)} /></td>
    </tr>)}
  </DataTable>;
}

export default function Dashboard({ data, period, setPeriod, newBot, openBot, onActions, notify }) {
  const { start, end } = periodBounds(Number(period));
  const copied = Boolean(data.archive);
  const result = useSnapshotSummary(copied, start, end);
  const historical = result?.summary;
  const report = React.useMemo(() => copied ? localSnapshotActivity(data, start, end) :
    reportActivity(data, { start, end }), [copied, data, start, end]);
  const days = extendDaily({ daily: historical ? mergeSnapshotDaily(historical, report) : report.daily }, start, end);
  const statusText = result?.error ? 'Статистика копії зараз недоступна' : 'Завантажуємо статистику копії…';
  const active = data.bots.filter(bot => bot.status === 'active').length;
  const metrics = [
    { title: 'Активні боти', value: active, icon: Bot, tone: 'violet', note: 'із ' + data.bots.length + ' у просторі' },
    { title: 'Активна аудиторія', value: report.active + (historical?.active || 0), icon: UsersRound, tone: 'blue', note: 'за період', historical: true },
    { title: 'Спроби квізів', value: report.attempts.length + (historical?.attempts || 0), icon: Trophy, tone: 'amber', note: 'за період', historical: true },
    { title: 'Видано ваучерів', value: report.vouchers.length + (historical?.vouchers || 0), icon: Gift, tone: 'teal', note: 'за період', historical: true },
  ];
  const exportOverview = async () => {
    try {
      const sheets = copied ? [
        { name: 'Огляд', labels: ['Показник', 'Значення'], rows: metrics.map(({ title, value }) => [title, value]) },
        { name: 'За днями', labels: ['День', 'Активні', 'Старти', 'Натискання', 'Спроби', 'Ваучери'],
          rows: days.map(row => [row.when, row.active, row.starts, row.clicks, row.quizzes, row.vouchers]) },
      ] : reportSheets(report);
      await exportWorkbook('brandbot-overview', sheets);
      notify('Огляд завантажено');
    }
    catch { notify('Не вдалося завантажити огляд'); }
  };
  return <>
    <PageHeader title="Огляд" description="Стан ботів, активність аудиторії та результати кампаній.">
      <label className="period-control"><CalendarDays size={17} aria-hidden="true" />
        <select aria-label="Період огляду" value={period} onChange={e => setPeriod(e.target.value)}>
          {timePeriods.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select></label>
      <Button icon={Plus} variant="primary" onClick={newBot}>Створити бота</Button>
    </PageHeader>
    <div className="metrics">
      {metrics.map(({ title, value, icon: Icon, tone, note, historical: needsHistory }) => <section className="metric panel" key={title}>
        <div className="metric-heading"><span>{title}</span><span className={'metric-icon tone-' + tone}><Icon size={18} /></span></div>
        <strong>{copied && needsHistory && !historical ? '—' : number(value)}</strong>
        <div className="metric-note"><span>{note}</span></div>
      </section>)}
    </div>
    {copied && !historical && <p className="muted" role="status">{statusText}</p>}
    <div className="dashboard-plots">
      {(!copied || historical) && <ActivityChart daily={days} />}
      <section className="panel health-panel">
        <PanelHeader title="Стан ботів" detail="Розподіл за статусом"><span className="metric-icon tone-green"><Activity size={18} /></span></PanelHeader>
        <div className="health-overview">
          <div className="health-track" aria-hidden="true">{[['active', active], ['paused', data.bots.filter(b => b.status === 'paused').length], ['draft', data.bots.filter(b => b.status === 'draft').length]].map(([tone, value]) => value > 0 && <span key={tone} className={tone} style={{ flex: value }} />)}</div>
          <dl className="health-list">
            {[['active', 'Активні', active], ['paused', 'Призупинені', data.bots.filter(b => b.status === 'paused').length], ['draft', 'Чернетки', data.bots.filter(b => b.status === 'draft').length]].map(([tone, label, value]) => <div key={tone}><dt><i className={tone} />{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </div>
        <div className="health-footer"><CircleCheck size={17} /><span>Локальне середовище доступне</span></div>
      </section>
    </div>
    <section className="panel bots-panel">
      <PanelHeader title="Мої боти" detail="Статус і швидкий перехід до сценаріїв">
        <div className="row-actions"><IconButton icon={Download} label="Завантажити огляд Excel" disabled={copied && !historical} onClick={exportOverview} /><LinkAction href="#bots">Усі боти</LinkAction></div>
      </PanelHeader>
      <BotTable list={data.bots.slice(0, 5).map(bot => ({ ...bot, users: copied ? bot.users : data.people.filter(person => person.botId === bot.id).length }))} open={openBot} onActions={onActions} />
    </section>
  </>;
}
