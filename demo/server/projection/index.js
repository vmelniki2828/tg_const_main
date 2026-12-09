import { mapDaily, mapPath, mapPerson, mapAttempt, mapPopularBlock, mapPopularButton } from './analytics.js';
import { mapCheck, mapGiveaway, mapLoyalty, mapVoucher } from './campaigns.js';
import { mapBot } from './scenarios.js';
import { id, key } from './values.js';

const maxTimeMS = 20000;
const limits = { people: 3000, attempts: 3000, codes: 3000, activity: 2500 };
const projections = {
  bots: 'id name username botUsername handle description token isActive createdAt updatedAt editorState',
  users: 'botId userId firstName lastName username firstSource firstSourceDate firstSubscribedAt lastSubscribedAt lastActivityTime isSubscribed totalSessions loyaltyStartedAt lastUnsubscribedAt pausedTime',
  quizstats: 'botId userId blockId correctAnswers totalQuestions percentage completionTime answers completedAt',
  triviastats: 'botId userId blockId success userAnswer promoCode completedAt',
  promocodes: 'botId code quizId activated activatedBy activatedAt',
  loyaltypromocodes: 'botId code period activated activatedBy activatedAt createdAt',
  usernavigationpaths: 'botId userId blockId blockName action buttonId buttonText previousBlockId timestamp sessionId',
  dailyactivitystats: 'botId date activeUsers startCommandUsers buttonClickUsers totalButtonClicks totalCommands',
  blockstats: 'botId blockId blockName enterCount uniqueUsers lastEnteredAt',
  buttonstats: 'botId blockId buttonId buttonText clickCount uniqueUsers lastClickedAt',
};
const localOwner = {
  id: 'owner', name: 'Локальний адміністратор', email: 'owner@brandbot.example',
  role: 'owner', active: true, reset: false,
};

function read(db, collection, { filter = {}, sort = {}, limit = 0 } = {}) {
  return db.collection(collection).find(filter, { projection: select(collection), maxTimeMS }).sort(sort).limit(limit).toArray();
}

function select(collection) {
  const fields = projections[collection]?.split(' ');
  return fields && Object.fromEntries(fields.map(field => [field, 1]));
}

async function sampleByBot(db, collection, botIds, limit, filter = {}) {
  const quota = Math.max(1, Math.floor(limit / Math.max(1, botIds.length)));
  const rows = await Promise.all(botIds.map(botId => read(db, collection, {
    filter: { botId, ...filter }, sort: { _id: -1 }, limit: quota,
  })));
  return rows.flat();
}

async function samplePaths(db, people) {
  const byBot = new Map();
  for (const person of people) {
    if (!id(person.userId)) continue;
    if (!byBot.has(person.botId)) byBot.set(person.botId, []);
    byBot.get(person.botId).push(person.userId);
  }
  const limit = Math.max(1, Math.floor(limits.activity / Math.max(1, byBot.size)));
  const rows = await Promise.all([...byBot].map(([botId, users]) => read(db, 'usernavigationpaths', {
    filter: { botId, userId: { $in: users } }, sort: { timestamp: -1 }, limit,
  })));
  return rows.flat();
}

async function sampleVoucherPools(db, collection, scope, filter, limit) {
  const pools = await db.collection(collection).aggregate([
    { $match: filter },
    { $project: select(collection) },
    { $group: {
      _id: { botId: '$botId', scope: '$' + scope, issued: { $eq: ['$activated', true] } },
      codes: { $topN: { sortBy: { _id: -1 }, output: '$$ROOT', n: 32 } },
    } },
    { $sort: { '_id.botId': 1, '_id.scope': 1, '_id.issued': 1 } },
  ], { maxTimeMS }).toArray();

  // Take one record from each pool before sampling further rows from larger pools.
  const sample = [];
  const depth = Math.max(0, ...pools.map(pool => pool.codes.length));
  for (let index = 0; index < depth && sample.length < limit; index++) {
    for (const pool of pools) {
      if (pool.codes[index]) sample.push(pool.codes[index]);
      if (sample.length === limit) break;
    }
  }
  return sample;
}

async function totals(db, collection, filter = {}) {
  const rows = await db.collection(collection).aggregate([
    { $match: filter }, { $group: { _id: '$botId', count: { $sum: 1 } } },
  ], { maxTimeMS }).toArray();
  return Object.fromEntries(rows.map(row => [id(row._id), row.count]));
}

export function projectWorkspace({
  bots, users = [], quizzes = [], trivia = [], quizCodes = [], loyaltyCodes = [],
  configs = [], giveaways = [], checkJobs = [], paths = [], daily = [], blocks = [], buttons = [], counts = {},
}) {
  const vouchers = [...quizCodes.map(row => mapVoucher(row)), ...loyaltyCodes.map(row => mapVoucher(row, true))];
  const people = users.map(mapPerson).filter(person => person.id);
  const peopleById = new Map(people.map(person => [key(person.botId, person.id), person]));
  const botsByName = bots.map((row, index) => {
    const bot = mapBot(row, index);
    bot.users = counts.users?.[bot.id] || 0;
    bot.completions = (counts.quiz?.[bot.id] || 0) + (counts.trivia?.[bot.id] || 0);
    bot.vouchers = (counts.quizIssued?.[bot.id] || 0) + (counts.loyaltyIssued?.[bot.id] || 0);
    return bot;
  });
  const scenarioBlocks = new Map(botsByName.flatMap(bot =>
    bot.blocks.map(block => [key(bot.id, block.id), block])));
  const quizVouchers = new Map(vouchers.filter(row => row.usedBy).map(row => [key(row.botId, row.scope, row.usedBy), row.code]));
  const attempts = [['quiz', quizzes], ['trivia', trivia]].flatMap(([type, rows]) => rows.map(row => {
    const botId = id(row.botId);
    const personId = id(row.userId);
    const blockId = id(row.blockId);
    return mapAttempt(row, { type, person: peopleById.get(key(botId, personId)), block: scenarioBlocks.get(key(botId, blockId)),
      voucher: quizVouchers.get(key(botId, blockId, personId)) });
  }));
  const configByBot = new Map(configs.map(config => [id(config.botId), config]));
  const checks = new Map();
  for (const row of checkJobs) {
    const botId = id(row.botId);
    if (botId && !checks.has(botId)) checks.set(botId, mapCheck(row));
  }

  return {
    schemaVersion: 2,
    bots: botsByName, people, attempts, codes: vouchers,
    loyalty: Object.fromEntries(botsByName.map(bot => [bot.id, mapLoyalty(configByBot.get(bot.id))])),
    giveaways: giveaways.map(mapGiveaway), activity: paths.map(mapPath).filter(Boolean), checks: Object.fromEntries(checks),
    team: [{ ...localOwner }], events: [], outbox: [],
    archive: { limits,
      daily: daily.map(mapDaily).filter(row => row.when),
      blocks: blocks.map(mapPopularBlock), buttons: buttons.map(mapPopularButton),
    },
  };
}

export async function loadWorkspace(db) {
  const bots = await read(db, 'bots', { sort: { _id: 1 } });
  const botIds = bots.map(row => id(row.id)).filter(Boolean);
  const byBot = { botId: { $in: botIds } };
  const activeCode = { activated: true };
  const sampleUsers = sampleByBot(db, 'users', botIds, limits.people);
  const [users, quizzes, trivia, quizCodes, loyaltyCodes,
    configs, giveaways, checkJobs, paths, daily, blocks, buttons, userCounts, quizCounts,
    triviaCounts, quizIssued, loyaltyIssued] = await Promise.all([
    sampleUsers,
    sampleByBot(db, 'quizstats', botIds, limits.attempts),
    read(db, 'triviastats', { filter: byBot, sort: { _id: -1 }, limit: limits.attempts }),
    sampleVoucherPools(db, 'promocodes', 'quizId', byBot, limits.codes / 2),
    sampleVoucherPools(db, 'loyaltypromocodes', 'period', byBot, limits.codes / 2),
    read(db, 'loyaltyconfigs', { filter: byBot }),
    read(db, 'giveaways', { filter: byBot, sort: { createdAt: -1 } }),
    read(db, 'loyaltycheckjobs', { filter: byBot, sort: { createdAt: -1 } }),
    sampleUsers.then(people => samplePaths(db, people)),
    read(db, 'dailyactivitystats', { filter: byBot, sort: { date: 1 } }),
    read(db, 'blockstats', { filter: byBot }),
    read(db, 'buttonstats', { filter: byBot }),
    totals(db, 'users', byBot),
    totals(db, 'quizstats', byBot),
    totals(db, 'triviastats', byBot),
    totals(db, 'promocodes', { ...byBot, ...activeCode }),
    totals(db, 'loyaltypromocodes', { ...byBot, ...activeCode }),
  ]);

  return projectWorkspace({ bots, users, quizzes, trivia, quizCodes,
    loyaltyCodes, configs, giveaways, checkJobs, paths, daily, blocks, buttons,
    counts: { users: userCounts, quiz: quizCounts, trivia: triviaCounts, quizIssued, loyaltyIssued } });
}
