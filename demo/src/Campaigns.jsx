import React, { useState } from 'react';
import { CalendarDays, ChevronRight, Download, FileUp, Play, Plus, Search, Settings2, Square, Trash2, Trophy } from 'lucide-react';
import { blockTypes, date, day, exportExcel, exportWorkbook, importCsv, number, periods, telegramHandle, uid } from './data';
import { AUTO_CHECK_INTERVAL, cancelJob, newJob } from './domain';
import { BotSelect, Button, Confirm, DataTable, Empty, Field, IconButton, PageHeader, PanelHeader, SectionTabs, Status } from './ui';
import AttemptDetails from './AttemptDetails';
import { archiveHref } from './workspace-api';

async function downloadReport(notify, name, headers, rows) {
  try { await exportExcel(name, headers, rows); notify('Звіт завантажено'); }
  catch { notify('Не вдалося створити звіт'); }
}

export function CodeInventory({ data, bot, scope, change, notify }) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [confirm, setConfirm] = useState(false);
  const codes = data.codes.filter(code => code.botId === bot.id && code.scope === scope);
  const filtered = codes.filter(code => code.code.toLowerCase().includes(query.toLowerCase()) && (filter === 'all' || Boolean(code.usedBy) === (filter === 'used')));
  const available = codes.filter(code => !code.usedBy).length;
  const scopeName = periods.includes(scope) ? scope : bot.blocks.find(block => block.id === scope)?.title || 'Ваучери';
  function add(raw) {
    const values = importCsv(raw).flatMap(row => row.length === 1 ? row[0].split(/\s+/) : [row[0]])
      .filter(code => code && !/^(?:code|promocode|promo_code|voucher|промокод|код|ваучер)$/i.test(code));
    let added = 0;
    change(state => {
      const unseen = new Set(state.codes.map(code => code.code.toUpperCase()));
      const additions = [];
      for (const code of values) {
        if (unseen.has(code.toUpperCase())) continue;
        unseen.add(code.toUpperCase());
        additions.push({ id: uid(), code, botId: bot.id, scope, usedBy: '', when: day(0) });
      }
      added = additions.length;
      return added ? { ...state, codes: [...state.codes, ...additions] } : state;
    }, 'Імпортовано ваучери · ' + scopeName);
    if (!added) { notify('Нових кодів немає'); return; }
    setText('');
    notify('Додано кодів: ' + added);
  }
  return <section className="panel inventory">
    <PanelHeader title="Ваучери" detail={number(available) + ' доступно · ' + number(codes.length - available) + ' видано'}>
      <Button icon={Download} onClick={() => downloadReport(notify, 'brandbot-vouchers', ['Код', 'Статус', 'Учасник'], codes.map(code => [code.code, code.usedBy ? 'Видано' : 'Доступний', code.usedBy]))}>Excel</Button>
      {data.archive && <a className="button secondary" href={archiveHref(periods.includes(scope) ? 'loyalty' : 'codes', bot.id, '', scope)}>Ваучери в архіві</a>}
    </PanelHeader>
    <div className="inventory-form">
      <form className="inline-input" onSubmit={e => { e.preventDefault(); add(text); }}>
        <input aria-label="Вставити коди" placeholder="Вставте коди через пробіл" value={text} onChange={event => setText(event.target.value)} />
        <Button type="submit" icon={Plus} disabled={!text.trim()}>Додати</Button>
      </form>
      <label className="upload-button"><FileUp size={17} /> Імпорт CSV<input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={async event => {
        const field = event.currentTarget, file = field.files[0];
        if (file) { try { add(await file.text()); } catch { notify('Не вдалося прочитати CSV'); } }
        field.value = '';
      }} /></label>
      <IconButton icon={Trash2} label="Видалити доступні ваучери" onClick={() => setConfirm(true)} disabled={!available} />
    </div>
    {!!codes.length && <div className="table-filters">
      <label className="search-field"><Search size={17} /><input type="search" aria-label="Пошук ваучера" placeholder="Пошук за кодом" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <select aria-label="Статус ваучера" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">Усі статуси</option><option value="available">Доступні</option><option value="used">Видані</option></select>
    </div>}
    <DataTable label="Ваучери" headings={['Код', 'Статус', 'Користувач']} empty={!filtered.length}>
      {filtered.map(code => <tr key={code.id}><th scope="row"><code>{code.code}</code></th>
        <td><Status value={code.usedBy ? 'draft' : 'active'} label={code.usedBy ? 'Видано' : 'Доступний'} /></td>
        <td>{data.people.find(person => person.botId === bot.id && person.id === code.usedBy)?.name || (code.usedBy ? code.usedBy : '—')}</td></tr>)}
    </DataTable>
    {confirm && <Confirm close={() => setConfirm(false)} title="Видалити доступні ваучери?" text={available + ' кодів буде видалено.'}
      onConfirm={() => { change(state => ({ ...state, codes: state.codes.filter(code => code.botId !== bot.id || code.scope !== scope || code.usedBy) }), 'Видалено доступні ваучери'); notify('Доступні ваучери видалено'); }} />}
  </section>;
}

export function Quizzes({ data, bot, bots, setBot, change, notify }) {
  const [type, setType] = useState('quiz');
  const [selected, setSelected] = useState('');
  const [tab, setTab] = useState('results');
  const [search, setSearch] = useState('');
  const [outcome, setOutcome] = useState('all');
  const [detail, setDetail] = useState(null);
  if (!bot) return <><PageHeader title="Квізи та вікторини" /><Empty title="Спочатку створіть бота" /></>;
  const blocks = [...new Map([...bot.published, ...bot.blocks].filter(block => block.type === type).map(block => [block.id, block])).values()];
  const block = blocks.find(block => block.id === selected) || blocks[0];
  const results = block ? data.attempts.filter(attempt => attempt.botId === bot.id && attempt.blockId === block.id) : [];
  const success = results.filter(result => result.success).length;
  const filtered = results.filter(result => (result.name + ' ' + result.handle).toLowerCase().includes(search.toLowerCase())
    && (outcome === 'all' || result.success === (outcome === 'success')));
  async function exportResults() {
    try {
      await exportWorkbook('brandbot-quiz-results', [
        { name: 'Спроби', labels: ['ID спроби','Учасник','Telegram','Результат','Бал','Дата','Тривалість (с)','Ваучер'],
          rows: filtered.map(r => [r.id, r.name, r.handle, r.success ? 'Успішно' : 'Помилка', r.score, r.when, r.duration, r.code]) },
        { name: 'Відповіді', labels: ['ID спроби','Запитання','Відповідь','Правильно'],
          rows: filtered.flatMap(r => (r.answers || []).map(a => [r.id, a.question, a.answer, a.correct ? 'Так' : 'Ні'])) },
      ]);
      notify('Звіт завантажено');
    } catch { notify('Не вдалося створити звіт'); }
  }
  return <>
    <PageHeader title="Квізи та вікторини" description="Результати проходження та ваучери для учасників.">
      <BotSelect bots={bots} value={bot.id} onChange={setBot} /><Button icon={Download} disabled={!filtered.length} onClick={exportResults}>Експорт Excel</Button>
    </PageHeader>
    <SectionTabs values={[[ 'quiz','Квізи' ], [ 'trivia','Вікторини' ]]} value={type} onChange={setType} label="Тип інтерактиву" />
    {!block ? <section className="panel"><Empty title="У сценарії немає блоків цього типу"><a className="button primary" href="#builder">Відкрити конструктор</a></Empty></section> :
      <div className="feature-grid">
        <section className="panel">
          <PanelHeader title={type === 'quiz' ? 'Квізи бота' : 'Вікторини бота'} detail={blocks.length + ' у сценарії'} />
          <div className="vertical-list">{blocks.map(item => <button key={item.id} type="button" aria-pressed={block.id === item.id} onClick={() => setSelected(item.id)}>
            <Trophy size={18} /><span>{item.title}<small>{blockTypes[item.type]}</small></span><ChevronRight size={16} /></button>)}</div>
          <div className="panel-inset"><a className="button secondary" href="#builder"><Settings2 size={17} /> Редагувати сценарій</a></div>
        </section>
        <div className="stack">
          <section className="panel"><PanelHeader title={block.title} detail={block.text}>
            {data.archive && <a className="button secondary" href={archiveHref(type === 'trivia' ? 'trivia' : 'attempts', bot.id, '', block.id)}>Спроби в архіві</a>}
          </PanelHeader>
            <div className="summary-strip">
              <div><small>Спроби</small><strong>{number(results.length)}</strong></div>
              <div><small>Успішно</small><strong>{number(success)}</strong></div>
              <div><small>Успішність</small><strong>{results.length ? Math.round(success / results.length * 100) : 0}%</strong></div>
            </div>
            <div className="panel-inset"><SectionTabs values={[[ 'results','Спроби' ], [ 'codes','Ваучери' ]]} value={tab} onChange={setTab} label="Перегляд квізу" /></div>
            {tab === 'results' && <>
              <div className="table-filters"><label className="search-field"><Search size={17} /><input type="search" aria-label="Пошук проходження" placeholder="Ім’я або Telegram" value={search} onChange={e => setSearch(e.target.value)} /></label>
                <select aria-label="Результат проходження" value={outcome} onChange={e => setOutcome(e.target.value)}><option value="all">Усі результати</option><option value="success">Успішні</option><option value="failed">Неуспішні</option></select></div>
              <DataTable label="Спроби" headings={['Учасник','Результат','Бал','Дата','']} empty={!filtered.length}>
                {filtered.map(result => <tr key={result.id}><th scope="row">{result.name}{result.handle && <small className="table-sub">{telegramHandle(result.handle)}</small>}</th>
                  <td><Status value={result.success ? 'active' : 'paused'} label={result.success ? 'Успішно' : 'Помилка'} /></td>
                  <td>{result.score}%</td><td>{date(result.when)}</td><td><IconButton icon={ChevronRight} label={'Деталі · ' + result.name} onClick={() => setDetail(result)} /></td></tr>)}
              </DataTable>
            </>}
          </section>
          {tab === 'codes' && <CodeInventory key={block.id} data={data} bot={bot} scope={block.id} change={change} notify={notify} />}
        </div>
      </div>}
    {detail && <AttemptDetails attempt={detail} close={() => setDetail(null)} />}
  </>;
}

export function Loyalty({ data, bot, bots, setBot, change, notify }) {
  const [period, setPeriod] = useState(periods[1]);
  if (!bot) return <><PageHeader title="Лояльність" /><Empty title="Спочатку створіть бота" /></>;
  const config = data.loyalty[bot.id];
  const job = data.checks[bot.id];
  const running = job?.state === 'running';
  const enabledPeriods = periods.filter(item => config.rewards[item].enabled);
  function save(patch) { change(state => ({ ...state, loyalty: { ...state.loyalty, [bot.id]: { ...state.loyalty[bot.id], ...patch } } })); }
  function reward(patch) { save({ rewards: { ...config.rewards, [period]: { ...config.rewards[period], ...patch } } }); }
  function start(scope) {
    const now = Date.now(), id = uid();
    change(state => newJob(state, bot.id, scope, 'manual', now, id), 'Запущено перевірку · ' + bot.name);
  }
  return <>
    <PageHeader title="Лояльність" description="Умови участі, періоди винагород і перевірка видачі ваучерів.">
      <BotSelect bots={bots} value={bot.id} onChange={setBot} />
      <Button variant="primary" icon={Play} onClick={() => start(null)} disabled={!config.enabled || !enabledPeriods.length || running}>Перевірити всі періоди</Button>
      <Button icon={Download} onClick={() => downloadReport(notify, 'brandbot-loyalty', ['Період','Ваучер','Учасник'],
        data.codes.filter(code => code.botId === bot.id && periods.includes(code.scope)).map(code => [code.scope, code.code, code.usedBy]))}>Експорт Excel</Button>
    </PageHeader>
    <div className="feature-grid">
      <div className="stack">
        <section className="panel">
          <PanelHeader title="Програма" detail="Налаштування участі" />
          <div className="panel-inset stack tight">
            <label className="toggle"><input type="checkbox" checked={config.enabled} onChange={e => save({ enabled: e.target.checked })} /><span>Програму увімкнено</span></label>
            <label className="toggle"><input type="checkbox" checked={config.auto} onChange={e => save({ auto: e.target.checked, nextCheckAt: Date.now() + AUTO_CHECK_INTERVAL })} /><span>Автоперевірка щохвилини для активного бота</span></label>
            {config.enabled && config.auto && bot.status === 'active' && enabledPeriods.length > 0 && <small className="muted">Наступна перевірка {new Date(config.nextCheckAt).toLocaleTimeString('uk-UA')}</small>}
            <label className="toggle"><input type="checkbox" checked={config.requires} onChange={e => save({ requires: e.target.checked })} /><span>Потрібна підписка на канал</span></label>
            {config.requires && <><Field label="Telegram-канал"><input value={config.channel} placeholder="@channel" onChange={e => save({ channel: e.target.value })} /></Field>
              <Field label="Назва каналу"><input value={config.channelTitle} onChange={e => save({ channelTitle: e.target.value })} /></Field>
              <Field label="Повідомлення для непідписаних"><textarea rows={2} value={config.missing} onChange={e => save({ missing: e.target.value })} /></Field></>}
          </div>
        </section>
        <section className="panel"><PanelHeader title="Періоди" /><div className="vertical-list">{periods.map(item => <button key={item} type="button" aria-pressed={period === item} onClick={() => setPeriod(item)}>
          <CalendarDays size={17} /><span>{item}<small>{config.rewards[item].enabled ? 'Увімкнено' : 'Вимкнено'}</small></span><ChevronRight size={16} /></button>)}</div></section>
      </div>
      <div className="stack">
        <section className="panel">
          <PanelHeader title={'Винагорода · ' + period}><Button icon={Play} onClick={() => start(period)} disabled={!config.enabled || !config.rewards[period].enabled || running}>Перевірити цей період</Button></PanelHeader>
          <div className="panel-inset stack tight">
            <label className="toggle"><input type="checkbox" checked={config.rewards[period].enabled} onChange={e => reward({ enabled: e.target.checked })} /><span>Видавати винагороду</span></label>
            <Field label="Повідомлення про винагороду"><textarea rows={2} value={config.rewards[period].message} onChange={e => reward({ message: e.target.value })} /></Field>
            {job && <div className="job">
              <strong role="status">{running ? 'Перевірка учасників' : job.state === 'done' ? 'Перевірку завершено' : 'Перевірку скасовано'}</strong>
              <small>{job.mode === 'auto' ? 'Автоматично' : 'Вручну'} · {job.selected.join(', ')}</small>
              <span>{job.checked} з {job.total} учасників</span>
              <progress aria-label="Перевірено учасників" value={job.total ? job.checked : Number(!running)} max={Math.max(1, job.total)} />
              <div className="job-counts"><span>Видано <b>{job.issued}</b></span><span>Видано раніше <b>{job.already}</b></span><span>Пропущено <b>{job.skipped}</b></span><span>Бракує кодів <b>{job.empty}</b></span></div>
              {running && <Button icon={Square} onClick={() => change(state => cancelJob(state, bot.id, Date.now()))}>Скасувати перевірку</Button>}
            </div>}
          </div>
        </section>
        <CodeInventory key={bot.id + period} data={data} bot={bot} scope={period} change={change} notify={notify} />
      </div>
    </div>
  </>;
}
