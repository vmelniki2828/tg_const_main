import { locale, messageError, t } from './i18n.js';
import React, { useState } from 'react';
import { Archive, ArchiveRestore, CalendarDays, ChevronRight, Download, Play, Plus, Search, Settings2, Square, Trophy } from 'lucide-react';
import { blockTypes, date, day, exportWorkbook, number, periods, telegramHandle, uid } from './data';
import { AUTO_CHECK_INTERVAL, cancelJob, newJob } from './domain';
import { BotSelect, Button, DataTable, Empty, Field, IconButton, PageHeader, PanelHeader, SearchField, SectionTabs, Status } from './ui';
import AttemptDetails from './AttemptDetails';
import CodeInventory, { downloadReport } from './CodeInventory';
import { vouchersHref } from './voucher-pools.js';
import { archivedCampaign, interactiveBlocks, setCampaignArchived } from './campaign-archive.js';
import QuizDraftForm from './QuizDraftForm';
import LoyaltyPeriodForm from './LoyaltyPeriodForm';
import { formatPeriodDuration, loyaltyPeriods, periodName, saveLoyaltyPeriod } from './loyalty-periods.js';
import { matchesSearch } from './list-search.js';
import { messagePlainText } from './message-format.js';
import { createQuizDraft } from './quiz-draft.js';
import { archiveHref } from './workspace-api';

export function Quizzes({ data, bot, bots, setBot, change, notify }) {
  const [type, setType] = useState('quiz');
  const [view, setView] = useState('current');
  const [selected, setSelected] = useState('');
  const [tab, setTab] = useState('results');
  const [search, setSearch] = useState('');
  const [outcome, setOutcome] = useState('all');
  const [detail, setDetail] = useState(null);
  const [creating, setCreating] = useState(false);
  const [blockQuery, setBlockQuery] = useState('');
  if (!bot) return <><PageHeader title={t("Квізи та вікторини")} /><Empty title={t("Спочатку створіть бота")} /></>;
  const archive = view === 'archive';
  const campaigns = interactiveBlocks(bot, type);
  const archived = campaigns.filter(block => archivedCampaign(bot, block.id))
    .sort((a, b) => archivedCampaign(bot, b.id).when.localeCompare(archivedCampaign(bot, a.id).when));
  const blocks = archive ? archived : campaigns.filter(block => !archivedCampaign(bot, block.id));
  const visible = blocks.filter(block => matchesSearch(blockQuery, block.title, messagePlainText(block.text, block.textFormatted),
    ...(block.questions || []).map(question => messagePlainText(question.text, question.formatted))));
  const block = visible.find(block => block.id === selected) || visible[0];
  const published = new Set(bot.published.map(item => item.id));
  const builder = '#builder/' + bot.id + (block ? '?' + new URLSearchParams({ block: block.id }) : '');
  function saveQuiz(input) {
    let quiz;
    const changed = change(state => {
      const current = state.bots.find(item => item.id === bot.id);
      if (!current) throw messageError('Спочатку створіть бота');
      const draft = createQuizDraft(current.blocks, input, current.archivedCampaigns);
      quiz = draft.quiz;
      return { ...state, bots: state.bots.map(item => item === current ?
        { ...current, blocks: draft.blocks, updated: day(0) } : item) };
    }, 'Створено чернетку квізу · ' + input.title.trim());
    if (!changed) throw messageError('Не вдалося створити чернетку квізу.');
    setType('quiz');
    setView('current');
    setBlockQuery('');
    setSelected(quiz.id);
    setTab('results');
    setSearch('');
    setOutcome('all');
    setCreating(false);
    notify('Чернетку квізу створено');
  }
  function changeArchive() {
    const now = Date.now();
    const message = archive ? 'Повернено з архіву' : 'Перенесено в архів';
    const changed = change(state => {
      const current = state.bots.find(item => item.id === bot.id);
      if (!current) return state;
      const next = setCampaignArchived(current, block.id, !archive, now);
      return next === current ? state : { ...state, bots: state.bots.map(item => item === current ? next : item) };
    }, t(message) + ' · ' + block.title);
    if (!changed) return;
    setView(archive ? 'current' : 'archive');
    setSelected(block.id);
    setBlockQuery('');
    notify(message);
  }
  const results = block ? data.attempts.filter(attempt => attempt.botId === bot.id && attempt.blockId === block.id) : [];
  const success = results.filter(result => result.success).length;
  const filtered = results.filter(result => (result.name + ' ' + result.handle).toLowerCase().includes(search.toLowerCase())
    && (outcome === 'all' || result.success === (outcome === 'success')));
  async function exportResults() {
    try {
      await exportWorkbook('brandbot-quiz-results', [
        { name: t("Спроби"), labels: [t("ID спроби"),t("Учасник"),'Telegram',t("Результат"),t("Бал"),t("Дата"),t("Тривалість (с)"),t("Ваучер")],
          rows: filtered.map(r => [r.id, r.name, r.handle, r.success ? t("Успішно") : t("Помилка"), r.score, r.when, r.duration, r.code]) },
        { name: t("Відповіді"), labels: [t("ID спроби"),t("Запитання"),t("Відповідь"),t("Правильно")],
          rows: filtered.flatMap(r => (r.answers || []).map(a => [r.id, a.question, a.answer, a.correct ? t("Так") : t("Ні")])) },
      ]);
      notify("Звіт завантажено");
    } catch { notify("Не вдалося створити звіт"); }
  }
  return <>
    <PageHeader title={t("Квізи та вікторини")} description={t("Результати проходження та ваучери для учасників.")}>
      <BotSelect bots={bots} value={bot.id} onChange={setBot} />
      <Button icon={Download} disabled={!filtered.length} onClick={exportResults}>{t("Експорт Excel")}</Button>
      <Button icon={Plus} variant="primary" onClick={() => setCreating(true)}>{t('Створити квіз')}</Button>
    </PageHeader>
    <div className="campaign-filters">
      <SectionTabs values={[[ 'quiz',t("Квізи") ], [ 'trivia',t("Вікторини") ]]} value={type} onChange={setType} label={t("Тип інтерактиву")} />
      <SectionTabs values={[[ 'current', t('У роботі') ], [ 'archive', t('Архів') + ' (' + number(archived.length) + ')' ]]}
        value={view} onChange={setView} label={t('Список квізів і вікторин')} />
    </div>
    {!blocks.length ? <section className="panel"><Empty title={t(archive ? 'Архів порожній' : 'Робочий список порожній')}>
      {!archive && !archived.length && <a className="button secondary" href={builder}>{t("Відкрити конструктор")}</a>}
    </Empty></section> :
      <div className="feature-grid">
        <section className="panel">
          <PanelHeader title={type === 'quiz' ? t("Квізи бота") : t("Вікторини бота")} />
          <div className="panel-inset"><SearchField label={t(type === 'quiz' ? 'Пошук квізів' : 'Пошук вікторин')}
            value={blockQuery} onChange={setBlockQuery} placeholder={t('Назва або текст запитання')} /></div>
          {!visible.length && <Empty title={t('Нічого не знайдено')} />}
          <div className="vertical-list">{visible.map(item => <button key={item.id} type="button" aria-pressed={block?.id === item.id} onClick={() => setSelected(item.id)}>
            <Trophy size={18} /><span>{item.title}<small>{archive ? date(archivedCampaign(bot, item.id).when) :
              t(published.has(item.id) ? blockTypes[item.type] : 'Чернетка')}</small></span><ChevronRight size={16} /></button>)}</div>
        </section>
        {block && <div className="stack">
          <section className="panel"><PanelHeader title={block.title} detail={messagePlainText(block.text, block.textFormatted)}>
            <div className="row-actions">
              {archive && <Status value="paused" label={t('Архівовано')} />}
              {!archive && !published.has(block.id) && <Status value="draft" />}
              {!archive && <a className="button secondary" href={builder}><Settings2 size={17} /> {t("Редагувати сценарій")}</a>}
              <Button icon={archive ? ArchiveRestore : Archive} onClick={changeArchive}>
                {t(archive ? 'Повернути з архіву' : 'Архівувати')}
              </Button>
              {tab === 'codes' && <a className="button secondary" href={vouchersHref(bot.id, type, block.id)}>{t('Керувати ваучерами')}</a>}
              {data.archive && <a className="button secondary" href={archiveHref(type === 'trivia' ? 'trivia' : 'attempts', bot.id, '', block.id)}>{t("Спроби в архіві")}</a>}
            </div>
          </PanelHeader>
            <div className="summary-strip">
              <div><small>{t("Спроби")}</small><strong>{number(results.length)}</strong></div>
              <div><small>{t("Успішно")}</small><strong>{number(success)}</strong></div>
              <div><small>{t("Успішність")}</small><strong>{results.length ? Math.round(success / results.length * 100) : 0}%</strong></div>
            </div>
            <div className="panel-inset"><SectionTabs values={[[ 'results',t("Спроби") ], [ 'codes',t("Ваучери") ]]} value={tab} onChange={setTab} label={t("Перегляд квізу")} /></div>
            {tab === 'results' && <>
              <div className="table-filters"><label className="search-field"><Search size={17} /><input type="search" aria-label={t("Пошук проходження")} placeholder={t("Ім’я або Telegram")} value={search} onChange={e => setSearch(e.target.value)} /></label>
                <select aria-label={t("Результат проходження")} value={outcome} onChange={e => setOutcome(e.target.value)}><option value="all">{t("Усі результати")}</option><option value="success">{t("Успішні")}</option><option value="failed">{t("Неуспішні")}</option></select></div>
              <DataTable label={t("Спроби")} headings={[t("Учасник"),t("Результат"),t("Бал"),t("Дата"),'']} empty={!filtered.length}>
                {filtered.map(result => <tr key={result.id}><th scope="row">{result.name}{result.handle && <small className="table-sub">{telegramHandle(result.handle)}</small>}</th>
                  <td><Status value={result.success ? 'active' : 'paused'} label={result.success ? t("Успішно") : t("Помилка")} /></td>
                  <td>{result.score}%</td><td>{date(result.when)}</td><td><IconButton icon={ChevronRight} label={t("Деталі · ") + result.name} onClick={() => setDetail(result)} /></td></tr>)}
              </DataTable>
            </>}
          </section>
          {tab === 'codes' && <CodeInventory key={block.id} data={data} bot={bot} scope={block.id} title={block.title} change={change} notify={notify} />}
        </div>}
      </div>}
    {creating && <QuizDraftForm bot={bot} close={() => setCreating(false)} save={saveQuiz} notify={notify} />}
    {detail && <AttemptDetails attempt={detail} close={() => setDetail(null)} />}
  </>;
}

export function Loyalty({ data, bot, bots, setBot, change, notify }) {
  const [periodId, setPeriodId] = useState(periods[1]);
  const [editing, setEditing] = useState(null);
  if (!bot) return <><PageHeader title={t("Лояльність")} /><Empty title={t("Спочатку створіть бота")} /></>;
  const config = data.loyalty[bot.id];
  const job = data.checks[bot.id];
  const running = job?.state === 'running';
  const options = loyaltyPeriods(config);
  const byId = new Map(options.map(item => [item.id, item]));
  const period = byId.get(periodId) || options[0];
  const enabledPeriods = options.some(item => item.enabled);
  function periodLabel(id) { return byId.has(id) ? periodName(byId.get(id)) : t(id); }
  function updateConfig(update) {
    return change(state => ({
      ...state, loyalty: { ...state.loyalty, [bot.id]: update(state.loyalty[bot.id]) },
    }));
  }
  function save(patch) { updateConfig(current => ({ ...current, ...patch })); }
  function reward(patch) {
    updateConfig(current => ({ ...current, rewards: {
      ...current.rewards, [period.id]: { ...current.rewards[period.id], ...patch },
    } }));
  }
  function savePeriod(values) {
    const id = editing === 'new' ? 'period-' + uid() : editing;
    if (!updateConfig(current => saveLoyaltyPeriod(current, id, values))) {
      throw messageError('Не вдалося зберегти період.');
    }
    setPeriodId(id);
    setEditing(null);
    notify('Період збережено');
  }
  function start(scope) {
    const now = Date.now(), id = uid();
    change(state => newJob(state, bot.id, scope, 'manual', now, id), "Запущено перевірку · " + bot.name);
  }
  return <>
    <PageHeader title={t("Лояльність")} description={t("Умови участі, періоди винагород і перевірка видачі ваучерів.")}>
      <BotSelect bots={bots} value={bot.id} onChange={setBot} />
      <Button variant="primary" icon={Play} onClick={() => start(null)} disabled={!config.enabled || !enabledPeriods || running}>{t("Перевірити всі періоди")}</Button>
      <Button icon={Download} onClick={() => downloadReport(notify, 'brandbot-loyalty', [t("Період"),t("Ваучер"),t("Учасник")],
        data.codes.filter(code => code.botId === bot.id && byId.has(code.scope)).map(code => [periodLabel(code.scope), code.code, code.usedBy]))}>{t("Експорт Excel")}</Button>
    </PageHeader>
    <div className="feature-grid">
      <div className="stack">
        <section className="panel">
          <PanelHeader title={t("Програма")} detail={t("Налаштування участі")} />
          <div className="panel-inset stack tight">
            <label className="toggle"><input type="checkbox" checked={config.enabled} onChange={e => save({ enabled: e.target.checked })} /><span>{t("Програму увімкнено")}</span></label>
            <label className="toggle"><input type="checkbox" checked={config.auto} onChange={e => save({ auto: e.target.checked, nextCheckAt: Date.now() + AUTO_CHECK_INTERVAL })} /><span>{t("Автоперевірка щохвилини для активного бота")}</span></label>
            {config.enabled && config.auto && bot.status === 'active' && enabledPeriods && <small className="muted">{t("Наступна перевірка")} {new Date(config.nextCheckAt).toLocaleTimeString(locale())}</small>}
            <label className="toggle"><input type="checkbox" checked={config.requires} onChange={e => save({ requires: e.target.checked })} /><span>{t("Потрібна підписка на канал")}</span></label>
            {config.requires && <><Field label={t("Telegram-канал")}><input value={config.channel} placeholder="@channel" onChange={e => save({ channel: e.target.value })} /></Field>
              <Field label={t("Назва каналу")}><input value={config.channelTitle} onChange={e => save({ channelTitle: e.target.value })} /></Field>
              <Field label={t("Повідомлення для непідписаних")}><textarea rows={2} value={config.missing} onChange={e => save({ missing: e.target.value })} /></Field></>}
          </div>
        </section>
        <section className="panel">
          <PanelHeader title={t('Періоди')}>
            <Button icon={Plus} onClick={() => setEditing('new')}>{t('Додати період')}</Button>
          </PanelHeader>
          <div className="vertical-list">{options.map(item => <button key={item.id} type="button"
            aria-pressed={period?.id === item.id} onClick={() => setPeriodId(item.id)}>
            <CalendarDays size={17} /><span>{periodName(item)}<small>
              {item.name && formatPeriodDuration(item.duration) + ' · '}{t(item.enabled ? 'Увімкнено' : 'Вимкнено')}
            </small></span><ChevronRight size={16} />
          </button>)}</div>
        </section>
      </div>
      <div className="stack">
        {period && <section className="panel">
          <PanelHeader title={t('Винагорода · ') + periodName(period)} detail={period.name ? formatPeriodDuration(period.duration) : undefined}>
            <div className="row-actions">
              <a className="button secondary" href={vouchersHref(bot.id, 'loyalty', period.id)}>{t('Керувати ваучерами')}</a>
              <Button icon={Settings2} onClick={() => setEditing(period.id)}>{t('Налаштувати період')}</Button>
              <Button icon={Play} onClick={() => start(period.id)} disabled={!config.enabled || !period.enabled || running}>{t('Перевірити цей період')}</Button>
            </div>
          </PanelHeader>
          <div className="panel-inset stack tight">
            <label className="toggle"><input type="checkbox" checked={period.enabled} onChange={e => reward({ enabled: e.target.checked })} /><span>{t("Видавати винагороду")}</span></label>
            <Field label={t("Повідомлення про винагороду")}><textarea rows={2} value={period.message} onChange={e => reward({ message: e.target.value })} /></Field>
            {job && <div className="job">
              <strong role="status">{running ? t("Перевірка учасників") : job.state === 'done' ? t("Перевірку завершено") : t("Перевірку скасовано")}</strong>
              <small>{job.mode === 'auto' ? t("Автоматично") : t("Вручну")} · {job.selected.map(periodLabel).join(', ')}</small>
              <span>{job.checked} {t("з")} {job.total} {t("учасників")}</span>
              <progress aria-label={t("Перевірено учасників")} value={job.total ? job.checked : Number(!running)} max={Math.max(1, job.total)} />
              <div className="job-counts"><span>{t("Видано")} <b>{job.issued}</b></span><span>{t("Видано раніше")} <b>{job.already}</b></span><span>{t("Пропущено")} <b>{job.skipped}</b></span><span>{t("Бракує кодів")} <b>{job.empty}</b></span></div>
              {running && <Button icon={Square} onClick={() => change(state => cancelJob(state, bot.id, Date.now()))}>{t("Скасувати перевірку")}</Button>}
            </div>}
          </div>
        </section>}
        {period && <CodeInventory key={period.id} data={data} bot={bot} scope={period.id}
          rewardPeriod={period} change={change} notify={notify} />}
      </div>
    </div>
    {editing && <LoyaltyPeriodForm key={editing} period={byId.get(editing)} save={savePeriod} close={() => setEditing(null)} />}
  </>;
}
