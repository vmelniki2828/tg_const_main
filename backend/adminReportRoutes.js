const express = require('express');
const { studioError } = require('./studioScenario');
const { createOverviewReports } = require('./overviewReports');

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

function createAdminReportRouter({ User, DailyUserActivity, BlockStats, ButtonStats, UserNavigationPath,
  QuizStats, TriviaStats, PromoCode, LoyaltyPromoCode }, overview = createOverviewReports(() => User.db.db)) {
  const router = express.Router();
  const route = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  const outcomeModels = [
    [QuizStats, 'completedAt', 'userId', 'quizzes'], [TriviaStats, 'completedAt', 'userId', 'quizzes'],
    [PromoCode, 'activatedAt', 'activatedBy', 'vouchers'], [LoyaltyPromoCode, 'activatedAt', 'activatedBy', 'vouchers'],
  ];

  async function reportUsers(botId, query, fields) {
    return User.find({ botId, ...memberScope(query) }).select(fields).maxTimeMS(QUERY_MS).lean();
  }

  function outcomes(botId, range, byDate) {
    return outcomeModels.map(([model, field, user, kind]) => aggregate(model, [
      { $match: { botId, [field]: range, ...(kind === 'vouchers' ? { activated: true } : {}) } },
      { $group: { _id: { user: '$' + user, ...(byDate && { day: byDay('$' + field) }) }, count: { $sum: 1 } } },
    ]));
  }

  async function summary(botId, query) {
    const range = dateRange(query);
    if (query.members !== '1') {
      const { snapshotSummary } = await import('../demo/server/snapshot-summary.js');
      return snapshotSummary(User.db.db, new URLSearchParams({ start: query.start, end: query.end, bot: botId }));
    }
    const [people, activity, ...counts] = await Promise.all([
      reportUsers(botId, query, 'userId -_id'),
      aggregate(DailyUserActivity, [
        { $match: { botId, date: range } },
        { $group: { _id: '$userId', days: { $push: byDay('$date') } } },
      ]),
      ...outcomes(botId, range, true),
    ]);
    const subscribed = new Set(people.map(person => person.userId));
    const dates = new Map();
    function day(when) {
      if (!dates.has(when)) dates.set(when, { when, active: 0, starts: null, clicks: null, quizzes: 0, vouchers: 0 });
      return dates.get(when);
    }
    let active = 0;
    for (const row of activity) {
      if (!subscribed.has(row._id)) continue;
      active++;
      for (const key of row.days) day(key).active++;
    }
    counts.forEach((rows, index) => {
      for (const row of rows) {
        if (subscribed.has(row._id.user)) day(row._id.day)[outcomeModels[index][3]] += row.count;
      }
    });
    const daily = [...dates.values()].sort((a, b) => a.when.localeCompare(b.when));
    return { active, daily };
  }

  router.get('/overview', route(async (req, res) => res.json(await overview.read(req.query))));
  router.get('/:botId/activity', route(async (req, res) => res.json(await summary(req.params.botId, req.query))));

  router.get('/:botId/sources', route(async (req, res) => {
    const { botId } = req.params;
    const range = dateRange(req.query);
    const [people, active, sessions, ...counts] = await Promise.all([
      reportUsers(botId, req.query, 'userId firstSource firstSourceDate firstSubscribedAt -_id'),
      aggregate(DailyUserActivity, [{ $match: { botId, date: range } },
        { $group: { _id: '$userId' } }]),
      aggregate(UserNavigationPath, [{ $match: { botId, timestamp: range } },
        { $group: { _id: { userId: '$userId', sessionId: '$sessionId' } } },
        { $group: { _id: '$_id.userId', count: { $sum: 1 } } }]),
      ...outcomes(botId, range, false),
    ]);
    const sources = new Map();
    const result = new Map();
    function add(source, field, count) {
      if (!result.has(source)) result.set(source, { source, count: 0, active: 0, sessions: 0, quizzes: 0, codes: 0 });
      result.get(source)[field] += count;
    }
    for (const person of people) {
      const source = person.firstSource || 'direct';
      sources.set(person.userId, source);
      const joined = person.firstSourceDate ?? person.firstSubscribedAt;
      if (joined instanceof Date && joined >= range.$gte && joined < range.$lt) add(source, 'count', 1);
    }
    function addForUser(user, field, count) {
      const source = sources.get(user);
      if (source !== undefined || req.query.members !== '1') add(source ?? 'direct', field, count);
    }
    for (const row of active) addForUser(row._id, 'active', 1);
    for (const row of sessions) addForUser(row._id, 'sessions', row.count);
    counts.forEach((rows, index) => {
      const field = outcomeModels[index][3] === 'vouchers' ? 'codes' : 'quizzes';
      for (const row of rows) addForUser(row._id.user, field, row.count);
    });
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
    console.error('Admin report request failed:', req.route?.path, error.name, error.code);
    res.status(error.code === 50 ? 504 : 503).json({ error: 'Не вдалося завантажити статистику.' });
  });
  return router;
}

module.exports = { createAdminReportRouter };
