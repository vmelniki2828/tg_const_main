import { locale, t } from './i18n.js';
import React from 'react';
import { Activity, BarChart3, Bot, CalendarDays, CircleCheck, Download, Ellipsis, Gift, Plus, Trophy, UsersRound } from 'lucide-react';
import { date, exportWorkbook, number, telegramHandle } from './data';
import { extendDaily, localSnapshotActivity, mergeSnapshotDaily, periodBounds, reportActivity, reportSheets } from './reports';
import { BotMark, Button, DataTable, IconButton, LinkAction, PageHeader, PanelHeader, Status } from './ui';
import { useSnapshotSummary } from './useSnapshotSummary';
import { loadLiveSummary } from './report-api.js';

export const timePeriods = [['7', 'Останні 7 днів'], ['14', 'Останні 14 днів'], ['30', 'Останні 30 днів']];

const Chart = React.lazy(() => import('./ActivityChart'));
const emptyActivity = { daily: [], attempts: [], vouchers: [], active: 0 };

export function ActivityChart(props) {
  return <React.Suspense fallback={<section className="panel chart-panel" aria-busy="true">
    <PanelHeader title={props.title || t("Активність аудиторії")} detail={props.caption} />
    <div className="chart-figure" />
  </section>}><Chart {...props} /></React.Suspense>;
}

export function BotStatisticsLink({ bot }) {
  const label = t('Статистика');
  return <a className="button secondary" href={'#analytics/' + encodeURIComponent(bot.id)}
    aria-label={label + ' · ' + bot.name}><BarChart3 size={16} aria-hidden="true" />{label}</a>;
}

export function BotTable({ list, open, onActions, showStatistics = false, showAudience = true }) {
  return <DataTable label={t("Список ботів")} headings={['Бот', 'Статус', ...(showAudience ? ['Аудиторія'] : []), 'Оновлено', '']} empty={!list.length}>
    {list.map(bot => <tr key={bot.id}>
      <th scope="row"><button className="table-bot" type="button" onClick={() => open(bot.id)}><BotMark bot={bot} />
        <span><strong>{bot.name}</strong><small>{telegramHandle(bot.handle) || bot.id}</small></span></button></th>
      <td><Status value={bot.status} /></td>
      {showAudience && <td className="numeric">{number(bot.users)}</td>}
      <td className="muted">{date(bot.updated)}</td>
      <td><div className="row-actions">{showStatistics && <BotStatisticsLink bot={bot} />}
        <IconButton icon={Ellipsis} label={t("Дії для ") + bot.name} onClick={() => onActions(bot)} /></div></td>
    </tr>)}
  </DataTable>;
}

export default function Dashboard({ data, period, setPeriod, newBot, openBot, onActions, notify, live = false }) {
  const { start, end } = periodBounds(Number(period));
  const copied = Boolean(data.archive);
  const remote = copied || live;
  const result = useSnapshotSummary(remote, start, end, undefined, live ? loadLiveSummary : undefined);
  const historical = result?.summary;
  const displayLocale = locale();
  const report = React.useMemo(() => live ? emptyActivity : copied ? localSnapshotActivity(data, start, end) :
    reportActivity(data, { start, end }), [live, copied, data, start, end, displayLocale]);
  const daily = live && historical ? historical.daily : historical ? mergeSnapshotDaily(historical, report) : report.daily;
  const days = extendDaily({ daily }, start, end);
  const statusText = live ? t(result?.error ? 'Не вдалося завантажити статистику.' : 'Завантажуємо…')
    : t(result?.error ? "Статистика копії зараз недоступна" : "Завантажуємо статистику копії…");
  const active = data.bots.filter(bot => bot.status === 'active').length;
  const metrics = [
    { title: t("Активні боти"), value: active, icon: Bot, tone: 'violet', note: t("із ") + data.bots.length + t(" у просторі") },
    { title: t("Активна аудиторія"), value: report.active + (historical?.active || 0), icon: UsersRound, tone: 'blue', note: t("за період"), historical: true },
    { title: t("Спроби квізів"), value: report.attempts.length + (historical?.attempts || 0), icon: Trophy, tone: 'amber', note: t("за період"), historical: true },
    { title: t("Видано ваучерів"), value: report.vouchers.length + (historical?.vouchers || 0), icon: Gift, tone: 'teal', note: t("за період"), historical: true },
  ];
  const exportOverview = async () => {
    try {
      const sheets = remote ? [
        { name: t("Огляд"), labels: [t("Показник"), t("Значення")], rows: metrics.map(({ title, value }) => [title, value]) },
        { name: t("За днями"), labels: [t("День"), t("Активні"), t("Старти"), t("Натискання"), t("Спроби"), t("Ваучери")],
          rows: days.map(row => [row.when, row.active, row.starts, row.clicks, row.quizzes, row.vouchers]) },
      ] : reportSheets(report);
      await exportWorkbook('brandbot-overview', sheets);
      notify("Огляд завантажено");
    }
    catch { notify("Не вдалося завантажити огляд"); }
  };
  return <>
    <PageHeader title={t("Огляд")} description={t("Стан ботів, активність аудиторії та результати кампаній.")}>
      <label className="period-control"><CalendarDays size={17} aria-hidden="true" />
        <select aria-label={t("Період огляду")} value={period} onChange={e => setPeriod(e.target.value)}>
          {timePeriods.map(([value, name]) => <option key={value} value={value}>{t(name)}</option>)}
        </select></label>
      <Button icon={Plus} variant="primary" onClick={newBot}>{t("Створити бота")}</Button>
    </PageHeader>
    <div className="metrics">
      {metrics.map(({ title, value, icon: Icon, tone, note, historical: needsHistory }) => <section className="metric panel" key={title}>
        <div className="metric-heading"><span>{title}</span><span className={'metric-icon tone-' + tone}><Icon size={18} /></span></div>
        <strong>{remote && needsHistory && !historical ? '—' : number(value)}</strong>
        <div className="metric-note"><span>{note}</span></div>
      </section>)}
    </div>
    {remote && !historical && <p className="muted" role="status">{statusText}</p>}
    <div className="dashboard-plots">
      {(!remote || historical) && <ActivityChart daily={days} />}
      <section className="panel health-panel">
        <PanelHeader title={t("Стан ботів")} detail={t("Розподіл за статусом")}><span className="metric-icon tone-green"><Activity size={18} /></span></PanelHeader>
        <div className="health-overview">
          <div className="health-track" aria-hidden="true">{[['active', active], ['paused', data.bots.filter(b => b.status === 'paused').length], ['draft', data.bots.filter(b => b.status === 'draft').length]].map(([tone, value]) => value > 0 && <span key={tone} className={tone} style={{ flex: value }} />)}</div>
          <dl className="health-list">
            {[['active', t("Активні"), active], ['paused', t("Призупинені"), data.bots.filter(b => b.status === 'paused').length], ['draft', t("Чернетки"), data.bots.filter(b => b.status === 'draft').length]].map(([tone, label, value]) => <div key={tone}><dt><i className={tone} />{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </div>
        {!live && <div className="health-footer"><CircleCheck size={17} /><span>{t("Локальне середовище доступне")}</span></div>}
      </section>
    </div>
    <section className="panel bots-panel">
      <PanelHeader title={t("Мої боти")} detail={t("Статус і швидкий перехід до сценаріїв")}>
        <div className="row-actions"><IconButton icon={Download} label={t("Завантажити огляд Excel")} disabled={remote && !historical} onClick={exportOverview} /><LinkAction href="#bots">{t("Усі боти")}</LinkAction></div>
      </PanelHeader>
      <BotTable list={data.bots.slice(0, 5).map(bot => ({ ...bot, users: remote ? bot.users : data.people.filter(person => person.botId === bot.id).length }))}
        open={openBot} onActions={onActions} showStatistics={live}
        showAudience={!live || data.bots.some(bot => Number.isFinite(bot.users))} />
    </section>
  </>;
}
