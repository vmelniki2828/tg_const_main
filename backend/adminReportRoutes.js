const express = require('express');
const { studioError } = require('./studioScenario');

const QUERY_MS = 8000;
const PAGE_SIZE = 30;
const DAY_MS = 86400000;
const sourceKey = { $cond: [{ $ne: [{ $ifNull: ['$firstSource', ''] }, ''] }, '$firstSource', 'direct'] };
const joinedDate = { $ifNull: ['$firstSourceDate', '$firstSubscribedAt'] };
const aggregate = (model, stages) => model.aggregate(stages).option({ maxTimeMS: QUERY_MS });
const escapes = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const memberScope = query => query.members === '1' ? { isSubscribed: true } : {};

function dateRange({ start, end }) {
  function parse(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
    const date = new Date(value);
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value ? +date : NaN;
  }
  const first = parse(start);
  const last = parse(end);
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first || last - first > 365 * DAY_MS) {
    throw studioError(400, 'Некоректний період статистики.');
  }
  return { $gte: new Date(first), $lt: new Date(last + DAY_MS) };
}

const joinedWithin = range => [{ $gte: [joinedDate, range.$gte] }, { $lt: [joinedDate, range.$lt] }];
const byDay = field => ({ $dateToString: { date: field, format: '%Y-%m-%d' } });

function lookupUser(User, query, user, bot) {
  return [
    { $lookup: { from: User.collection.name, let: { user, bot },
      pipeline: [
        { $match: { ...memberScope(query), $expr: { $and: [{ $eq: ['$userId', '$$user'] }, { $eq: ['$botId', '$$bot'] }] } } },
        { $project: { _id: 0, source: sourceKey } },
      ], as: 'person',
    } },
    { $unwind: { path: '$person', preserveNullAndEmptyArrays: query.members !== '1' } },
  ];
}

function createAdminReportRouter({ User, DailyUserActivity, BlockStats, ButtonStats, UserNavigationPath,
  QuizStats, TriviaStats, PromoCode, LoyaltyPromoCode }) {
  const router = express.Router();
  const route = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  const outcomeModels = [
    [QuizStats, 'completedAt', 'userId', 'quizzes'], [TriviaStats, 'completedAt', 'userId', 'quizzes'],
    [PromoCode, 'activatedAt', 'activatedBy', 'vouchers'], [LoyaltyPromoCode, 'activatedAt', 'activatedBy', 'vouchers'],
  ];
  const counts = (botId, range, query, keyFor) => outcomeModels.map(([model, field, user, kind]) => aggregate(model, [
    { $match: { botId, [field]: range, ...(kind === 'vouchers' ? { activated: true } : {}) } },
    ...lookupUser(User, query, '$' + user, '$botId'),
    { $group: { _id: keyFor(field), count: { $sum: 1 } } },
  ]));

  async function summary(botId, query) {
    const range = dateRange(query);
    if (query.members !== '1' || !botId) {
      const { snapshotSummary } = await import('../demo/server/snapshot-summary.js');
      const params = new URLSearchParams({ start: query.start, end: query.end });
      if (botId) params.set('bot', botId);
      return snapshotSummary(User.db.db, params);
    }
    const filters = [{ $match: { botId, date: range } }, ...lookupUser(User, query, '$userId', '$botId')];
    const [activity, distinct, ...outcomes] = await Promise.all([
      aggregate(DailyUserActivity, [...filters, { $group: { _id: byDay('$date'), active: { $sum: 1 } } }]),
      aggregate(DailyUserActivity, [...filters, { $group: { _id: '$userId' } }, { $count: 'total' }]),
      ...counts(botId, range, query, field => byDay('$' + field)),
    ]);
    const dates = new Map();
    function day(when) {
      if (!dates.has(when)) dates.set(when, { when, active: 0, starts: null, clicks: null, quizzes: 0, vouchers: 0 });
      return dates.get(when);
    }
    activity.forEach(row => { day(row._id).active = row.active; });
    outcomes.forEach((rows, index) => rows.forEach(row => { day(row._id)[outcomeModels[index][3]] += row.count; }));
    const daily = [...dates.values()].sort((a, b) => a.when.localeCompare(b.when));
    return { active: distinct[0]?.total ?? 0, daily };
  }

  router.get('/overview', route(async (req, res) => res.json(await summary(null, req.query))));
  router.get('/:botId/activity', route(async (req, res) => res.json(await summary(req.params.botId, req.query))));

  router.get('/:botId/sources', route(async (req, res) => {
    const { botId } = req.params;
    const range = dateRange(req.query);
    const source = { $ifNull: ['$person.source', 'direct'] };
    const bySource = { $group: { _id: source, count: { $sum: 1 } } };
    const person = lookupUser(User, req.query, '$_id.userId', '$_id.botId');
    const [joined, active, sessions, ...outcomes] = await Promise.all([
      aggregate(User, [{ $match: { botId, ...memberScope(req.query), $expr: { $and: joinedWithin(range) } } },
        { $group: { _id: sourceKey, count: { $sum: 1 } } }]),
      aggregate(DailyUserActivity, [{ $match: { botId, date: range } },
        { $group: { _id: { botId: '$botId', userId: '$userId' } } }, ...person, bySource]),
      aggregate(UserNavigationPath, [{ $match: { botId, timestamp: range } },
        { $group: { _id: { botId: '$botId', userId: '$userId', sessionId: '$sessionId' } } }, ...person, bySource]),
      ...counts(botId, range, req.query, () => source),
    ]);
    const result = new Map();
    const merge = (rows, field) => rows.forEach(({ _id, count }) => {
      if (!result.has(_id)) result.set(_id, { source: _id, count: 0, active: 0, sessions: 0, quizzes: 0, codes: 0 });
      result.get(_id)[field] += count;
    });
    merge(joined, 'count'); merge(active, 'active'); merge(sessions, 'sessions');
    outcomes.forEach((rows, index) => merge(rows, outcomeModels[index][3] === 'vouchers' ? 'codes' : 'quizzes'));
    res.json({ sources: [...result.values()].sort((a, b) => b.count - a.count || b.active - a.active) });
  }));

  router.get('/:botId/users', route(async (req, res) => {
    const { botId } = req.params;
    const { search = '', source = '', history } = req.query;
    const page = Number(req.query.page ?? 1);
    const range = dateRange(req.query);
    if (typeof search !== 'string' || search.length > 120 || typeof source !== 'string' || source.length > 120 ||
        !Number.isSafeInteger(page) || page < 1 || page > 10000) throw studioError(400, 'Некоректний фільтр.');
    const term = search.trim().replace(/^@/, '');
    const filter = { botId, ...memberScope(req.query) };
    if (term) {
      const pattern = { $regex: escapes(term), $options: 'i' };
      filter.$or = ['firstName', 'lastName', 'username'].map(field => ({ [field]: pattern }));
      if (/^\d+$/.test(term) && Number.isSafeInteger(Number(term))) filter.$or.push({ userId: Number(term) });
      filter.$or.push({ $expr: { $regexMatch: { input: { $concat: [{ $ifNull: ['$firstName', ''] }, ' ',
        { $ifNull: ['$lastName', ''] }] }, regex: escapes(term), options: 'i' } } });
    }
    if (history !== '1') {
      const predicates = joinedWithin(range);
      if (source) predicates.push({ $eq: [sourceKey, { $literal: source }] });
      filter.$expr = { $and: predicates };
    }
    const [total, people] = await Promise.all([
      User.countDocuments(filter).maxTimeMS(QUERY_MS),
      User.find(filter).select('userId username firstName lastName firstSource firstSourceDate firstSubscribedAt lastActivityTime isSubscribed')
        .sort({ firstSourceDate: -1, _id: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).maxTimeMS(QUERY_MS).lean(),
    ]);
    res.json({ total, page, pageSize: PAGE_SIZE, users: people.map(person => ({
      id: String(person.userId), name: [person.firstName, person.lastName].filter(Boolean).join(' ') || person.username || String(person.userId),
      handle: person.username ?? '', source: person.firstSource || 'direct',
      joined: person.firstSourceDate ?? person.firstSubscribedAt, lastSeen: person.lastActivityTime, subscribed: person.isSubscribed === true,
    })) });
  }));

  router.get('/:botId/popular', route(async (req, res) => {
    const { botId } = req.params;
    const [blocks, buttons] = await Promise.all([
      BlockStats.find({ botId }).select('blockId blockName enterCount uniqueUsers').sort({ enterCount: -1 }).limit(20).maxTimeMS(QUERY_MS).lean(),
      ButtonStats.find({ botId }).select('buttonId blockId buttonText clickCount uniqueUsers').sort({ clickCount: -1 }).limit(20).maxTimeMS(QUERY_MS).lean(),
    ]);
    res.json({
      blocks: blocks.map(row => ({ id: row.blockId, title: row.blockName || row.blockId, count: row.enterCount, people: row.uniqueUsers })),
      buttons: buttons.map(row => ({ id: row.buttonId, blockId: row.blockId, title: row.buttonText || row.buttonId,
        count: row.clickCount, people: row.uniqueUsers })),
    });
  }));

  router.get('/:botId/paths/:userId', route(async (req, res) => {
    const { botId, userId } = req.params;
    if (!/^\d+$/.test(userId) || !Number.isSafeInteger(Number(userId))) throw studioError(400, 'Некоректний користувач.');
    const query = { botId, userId: Number(userId), timestamp: dateRange(req.query) };
    const rows = await UserNavigationPath.find(query).select('sessionId timestamp action blockName blockId buttonText buttonId')
      .sort({ timestamp: -1, _id: -1 }).limit(101).maxTimeMS(QUERY_MS).lean();
    res.json({ truncated: rows.length > 100, events: rows.slice(0, 100).map(row => ({
      id: String(row._id), session: row.sessionId, when: row.timestamp, type: row.action,
      block: row.blockName || row.blockId, button: row.buttonText || row.buttonId,
    })) });
  }));

  router.use((error, req, res, next) => {
    if (error.status && error.status < 500) return res.status(error.status).json({ error: error.message });
    console.error('Admin report request failed:', error.name);
    res.status(error.code === 50 ? 504 : 503).json({ error: 'Не вдалося завантажити статистику.' });
  });
  return router;
}

module.exports = { createAdminReportRouter };
