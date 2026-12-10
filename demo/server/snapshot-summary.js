import { WorkspaceError } from './workspace-store.js';

const dayMs = 86400000;
const options = { maxTimeMS: 12000 };
export const overviewPeriods = [7, 14, 30];
export function overviewStart(end, days) {
  return new Date(+date(end) - (days - 1) * dayMs).toISOString().slice(0, 10);
}
const groupDay = field => ({ $dateToString: { date: '$' + field, format: '%Y-%m-%d' } });
function date(value) {
  const day = new Date(value || 'invalid');
  return /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(+day) &&
    day.toISOString().slice(0, 10) === value ? day : null;
}

async function summaryRows(db, start, end, scope, audienceStages) {
  const range = { $gte: start, $lt: new Date(+end + dayMs) };
  const aggregate = (name, ...stages) => db.collection(name).aggregate(stages, options).toArray();
  const counts = (name, field, filter = {}) => aggregate(name,
    { $match: { ...scope, ...filter, [field]: range } },
    { $group: { _id: groupDay(field), count: { $sum: 1 } } });
  const [activity, distinct, quizzes, trivias, promos, loyalty] = await Promise.all([
    aggregate('dailyactivitystats', { $match: { ...scope, date: range } },
      { $group: { _id: groupDay('date'), active: { $sum: '$activeUsers' }, starts: { $sum: '$totalCommands' }, clicks: { $sum: '$totalButtonClicks' } } }),
    aggregate('dailyuseractivities', { $match: { ...scope, date: range } }, ...audienceStages),
    counts('quizstats', 'completedAt'),
    counts('triviastats', 'completedAt'),
    counts('promocodes', 'activatedAt', { activated: true }),
    counts('loyaltypromocodes', 'activatedAt', { activated: true }),
  ]);
  const byDay = new Map();
  function row(when) {
    if (!byDay.has(when)) byDay.set(when, { when, active: 0, starts: 0, clicks: 0, quizzes: 0, vouchers: 0 });
    return byDay.get(when);
  }
  for (const { _id, ...totals } of activity) Object.assign(row(_id), totals);
  for (const item of [...quizzes, ...trivias]) row(item._id).quizzes += item.count;
  for (const item of [...promos, ...loyalty]) row(item._id).vouchers += item.count;
  return { daily: [...byDay.values()], distinct };
}

function totals(daily, active) {
  return {
    active,
    attempts: daily.reduce((sum, row) => sum + row.quizzes, 0),
    vouchers: daily.reduce((sum, row) => sum + row.vouchers, 0),
    daily,
  };
}

export async function snapshotSummary(db, params) {
  const start = date(params.get('start')), end = date(params.get('end'));
  const bot = params.get('bot');
  if (!start || !end || end < start || (+end - +start) / dayMs > 365 || bot?.length > 100) {
    throw new WorkspaceError(400, 'Некоректний період статистики.');
  }
  const { daily, distinct } = await summaryRows(db, start, end, bot ? { botId: bot } : {}, [
    { $group: { _id: { botId: '$botId', userId: '$userId' } } },
    { $count: 'total' },
  ]);
  return totals(daily, distinct[0]?.total || 0);
}

export async function snapshotOverview(db, end) {
  // All presets end today, so each bot/user pair contributes according to its latest active day.
  const { daily, distinct } = await summaryRows(db, date(overviewStart(end, overviewPeriods.at(-1))), date(end), {}, [
    { $group: { _id: { botId: '$botId', userId: '$userId' }, lastSeen: { $max: '$date' } } },
    { $group: { _id: groupDay('lastSeen'), count: { $sum: 1 } } },
  ]);
  return Object.fromEntries(overviewPeriods.map(days => {
    const start = overviewStart(end, days);
    const active = distinct.reduce((sum, row) => sum + (row._id >= start ? row.count : 0), 0);
    return [start, totals(daily.filter(row => row.when >= start), active)];
  }));
}
