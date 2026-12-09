import { WorkspaceError } from './workspace-store.js';

const dayMs = 86400000;
const options = { maxTimeMS: 12000 };
const groupDay = field => ({ $dateToString: { date: '$' + field, format: '%Y-%m-%d' } });
function date(value) {
  const day = new Date(value || 'invalid');
  return /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(+day) &&
    day.toISOString().slice(0, 10) === value ? day : null;
}

export async function snapshotSummary(db, params) {
  const start = date(params.get('start')), end = date(params.get('end'));
  const bot = params.get('bot');
  if (!start || !end || end < start || (+end - +start) / dayMs > 365 || bot?.length > 100) {
    throw new WorkspaceError(400, 'Некоректний період статистики.');
  }
  const range = { $gte: start, $lt: new Date(+end + dayMs) };
  const scope = bot ? { botId: bot } : {};
  const aggregate = (name, ...stages) => db.collection(name).aggregate(stages, options).toArray();
  const counts = (name, field, filter = {}) => aggregate(name,
    { $match: { ...scope, ...filter, [field]: range } },
    { $group: { _id: groupDay(field), count: { $sum: 1 } } });
  const [activity, distinct, quizzes, trivias, promos, loyalty] = await Promise.all([
    aggregate('dailyactivitystats', { $match: { ...scope, date: range } },
      { $group: { _id: groupDay('date'), active: { $sum: '$activeUsers' }, starts: { $sum: '$totalCommands' }, clicks: { $sum: '$totalButtonClicks' } } }),
    aggregate('dailyuseractivities', { $match: { ...scope, date: range } },
      { $group: { _id: { botId: '$botId', userId: '$userId' } } }, { $count: 'total' }),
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
  const daily = [...byDay.values()];
  return {
    active: distinct[0]?.total || 0,
    attempts: daily.reduce((sum, row) => sum + row.quizzes, 0),
    vouchers: daily.reduce((sum, row) => sum + row.vouchers, 0),
    daily,
  };
}
