import { t } from './i18n.js';
import { day } from './data.js';
import { scenarioBlockRecords } from './campaign-archive.js';

const DAY = 86400000;
const dayKey = value => value?.slice(0, 10);
const within = (value, start, end) => !!value && (!start || dayKey(value) >= start) && (!end || dayKey(value) <= end);

export function reportActivity(state, { botId, start, end, loyaltyOnly } = {}) {
  const bots = state.bots.filter(bot => !botId || bot.id === botId);
  const groupKey = value => value.botId + '/' + value.id;
  const list = state.people.filter(p => (!botId || p.botId === botId) && (!loyaltyOnly || p.subscribed));
  const audience = new Map(list.map(p => [groupKey(p), p]));
  const entryKey = value => value.botId + '/' + value.personId;
  const events = state.activity.filter(event => audience.has(entryKey(event)) && within(event.when, start, end));
  const attempts = state.attempts.filter(result => (!botId || result.botId === botId) &&
    (!loyaltyOnly || audience.has(entryKey(result))) && within(result.when, start, end));
  const vouchers = state.codes.filter(code => (!botId || code.botId === botId) && code.usedBy &&
    (!loyaltyOnly || audience.has(code.botId + '/' + code.usedBy)) && within(code.when, start, end));
  const participants = list.filter(p => within(p.joined, start, end));
  const sources = new Map();
  const daily = new Map();
  const blocks = new Map();
  const buttons = new Map();
  const sessionTimes = new Map();
  const personStats = new Map(list.map(person => [groupKey(person), { sessions: new Set(), seconds: 0, quizzes: 0, vouchers: 0 }]));
  const blockKey = (botId, blockId) => JSON.stringify([botId, blockId]);
  const buttonKey = (botId, blockId, buttonId) => JSON.stringify([botId, blockId, buttonId]);
  const blockNames = new Map(bots.flatMap(b => scenarioBlockRecords(b).map(block => [blockKey(b.id, block.id), block.title])));
  const buttonNames = new Map(bots.flatMap(b => scenarioBlockRecords(b).flatMap(block =>
    block.buttons.map(button => [buttonKey(b.id, block.id, button.id), button.label]))));

  function sourceRow(name) {
    if (!sources.has(name)) sources.set(name, { source: name, count: 0, quizzes: 0, codes: 0, active: new Set(), sessions: new Set(), seconds: 0 });
    return sources.get(name);
  }
  function dateRow(when) {
    const key = dayKey(when);
    if (!daily.has(key)) daily.set(key, { when: key, joined: 0, active: new Set(), starts: 0, clicks: 0, quizzes: 0, vouchers: 0 });
    return daily.get(key);
  }
  for (const p of participants) { sourceRow(p.source).count++; dateRow(p.joined).joined++; }
  for (const event of events) {
    const person = audience.get(entryKey(event));
    const source = sourceRow(event.source || person.source);
    source.active.add(entryKey(event));
    source.sessions.add(event.sessionId);
    const stats = personStats.get(entryKey(event));
    stats.sessions.add(event.sessionId);
    const daily = dateRow(event.when);
    daily.active.add(entryKey(event));
    if (event.type === 'start') daily.starts++;
    if (event.type === 'click') daily.clicks++;
    if (event.blockId && ['enter', 'start'].includes(event.type)) {
      const key = blockKey(event.botId, event.blockId);
      const name = blockNames.get(key) || event.blockTitle || t('Архівний блок');
      if (!blocks.has(key)) blocks.set(key, { id: event.blockId, botId: event.botId, title: name, count: 0, people: new Set() });
      const block = blocks.get(key);
      block.count++;
      block.people.add(entryKey(event));
    }
    if (event.buttonId) {
      const key = buttonKey(event.botId, event.blockId, event.buttonId);
      const title = event.buttonTitle || buttonNames.get(key) || t('Архівна кнопка');
      if (!buttons.has(key)) buttons.set(key, { id: event.buttonId, botId: event.botId, blockId: event.blockId, title, count: 0, people: new Set() });
      const button = buttons.get(key);
      button.count++;
      button.people.add(entryKey(event));
    }
    const time = Date.parse(event.when);
    const sessionKey = JSON.stringify([event.botId, event.personId, event.sessionId]);
    const session = sessionTimes.get(sessionKey);
    if (session) { session.start = Math.min(session.start, time); session.end = Math.max(session.end, time); }
    else sessionTimes.set(sessionKey, { start: time, end: time, source, stats });
  }
  sessionTimes.forEach(({ start, end, source, stats }) => {
    const elapsed = Math.round((end - start) / 1000);
    source.seconds += elapsed;
    stats.seconds += elapsed;
  });
  for (const attempt of attempts) {
    dateRow(attempt.when).quizzes++;
    const person = audience.get(entryKey(attempt));
    if (person) {
      sourceRow(person.source).quizzes++;
      personStats.get(entryKey(attempt)).quizzes++;
    }
  }
  for (const voucher of vouchers) {
    const person = audience.get(voucher.botId + '/' + voucher.usedBy);
    dateRow(voucher.when).vouchers++;
    if (person) {
      sourceRow(person.source).codes++;
      personStats.get(groupKey(person)).vouchers++;
    }
  }
  const popular = map => [...map.values()].map(item => ({ ...item, people: item.people.size })).sort((a, b) => b.count - a.count);
  return {
    list: list.map(person => {
      const stats = personStats.get(groupKey(person));
      return { ...person, periodStats: { ...stats, sessions: stats.sessions.size } };
    }),
    events, attempts, vouchers, participants, active: new Set(events.map(entryKey)).size,
    sources: [...sources.values()].map(row => ({ ...row, active: row.active.size, sessions: row.sessions.size })).sort((a, b) => b.count - a.count),
    daily: [...daily.values()].map(row => ({ ...row, active: row.active.size })).sort((a, b) => a.when.localeCompare(b.when)),
    blocks: popular(blocks), buttons: popular(buttons),
  };
}

export function extendDaily(report, start, end) {
  if (!start || !end) return report.daily;
  if ((Date.parse(end) - Date.parse(start)) / DAY >= 366) return report.daily;
  const byDay = new Map(report.daily.map(item => [item.when, item]));
  const result = [];
  for (let time = Date.parse(start); time <= Date.parse(end); time += DAY) {
    const when = new Date(time).toISOString().slice(0, 10);
    result.push(byDay.get(when) || { when, joined: 0, active: 0, starts: 0, clicks: 0, quizzes: 0, vouchers: 0 });
  }
  return result;
}

export function periodBounds(days) {
  return { start: day(days - 1).slice(0, 10), end: day(0).slice(0, 10) };
}

export function localSnapshotActivity(state, start, end, botId) {
  const tester = id => id.startsWith('demo-tester-');
  return reportActivity({
    bots: state.bots,
    people: state.people.filter(person => tester(person.id)),
    activity: state.activity.filter(event => tester(event.personId)),
    attempts: state.attempts.filter(attempt => tester(attempt.personId)),
    codes: state.codes.filter(code => code.issuedLocally),
  }, { botId, start, end });
}

export function mergeSnapshotDaily(snapshot, local) {
  const rows = new Map(snapshot.daily.map(row => [row.when, { ...row }]));
  for (const row of local.daily) {
    const original = rows.get(row.when);
    rows.set(row.when, { when: row.when, joined: row.joined, active: row.active + (original?.active || 0),
      starts: row.starts + (original?.starts || 0), clicks: row.clicks + (original?.clicks || 0),
      quizzes: row.quizzes + (original?.quizzes || 0), vouchers: row.vouchers + (original?.vouchers || 0) });
  }
  return [...rows.values()].sort((a, b) => a.when.localeCompare(b.when));
}

export function reportSheets(report) {
  const sheets = [
    { name: 'Огляд', labels: ['Показник','Значення'], rows: [
      [t('Нові користувачі'), report.participants.length], [t('Активні користувачі'), report.active],
      [t('Спроби квізів'), report.attempts.length], [t('Видані ваучери'), report.vouchers.length],
    ] },
    { name: 'Джерела', labels: ['Джерело','Нові','Активні','Сесії','Активний час (с)','Квізи','Ваучери'],
      rows: report.sources.map(row => [t(row.source),row.count,row.active,row.sessions,row.seconds,row.quizzes,row.codes]) },
    { name: 'За днями', labels: ['День','Нові','Активні','Команди старт','Кліки','Квізи','Ваучери'],
      rows: report.daily.map(row => [row.when,row.joined,row.active,row.starts,row.clicks,row.quizzes,row.vouchers]) },
    { name: 'Користувачі', labels: ['Бот','Telegram ID','Ім’я','Джерело','Сесії','Активний час (с)','Квізи','Ваучери'],
      rows: [...report.list].sort((a,b) => b.periodStats.sessions - a.periodStats.sessions)
        .map(p => [p.botId,p.id,p.name,t(p.source),p.periodStats.sessions,p.periodStats.seconds,p.periodStats.quizzes,p.periodStats.vouchers]) },
    { name: 'Популярні блоки', labels: ['Блок','Переходи','Учасники'], rows: report.blocks.map(b => [b.title,b.count,b.people]) },
    { name: 'Популярні кнопки', labels: ['Кнопка','Натискання','Учасники'], rows: report.buttons.map(b => [b.title,b.count,b.people]) },
    { name: 'Маршрути', labels: ['Бот','Telegram ID','Джерело','Сесія','Подія','Блок','Кнопка','Дата'],
      rows: report.events.map(e => [e.botId,e.personId,t(e.source) || '',e.sessionId,e.type,e.blockTitle || e.blockId,e.buttonTitle || e.buttonId,e.when]) },
  ];
  return sheets.map(sheet => ({ ...sheet, name: t(sheet.name), labels: sheet.labels.map(label => t(label)) }));
}
