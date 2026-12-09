import { WorkspaceError } from './workspace-store.js';
import { mapAttempt, mapPath, mapPerson } from './projection/analytics.js';
import { mapVoucher, periodLabels } from './projection/campaigns.js';
import { documentTime, id, key } from './projection/values.js';

const pageSize = 50;
const literalRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const event = row => mapPath(row) || ({
  id: id(row._id), botId: id(row.botId), personId: id(row.userId), sessionId: id(row.sessionId),
  type: 'exit', blockId: id(row.blockId), blockTitle: row.blockName, when: documentTime(row, row.timestamp),
});

const tables = {
  people: { collection: 'users', select: 'userId firstName lastName username firstSource firstSourceDate firstSubscribedAt lastActivityTime isSubscribed totalSessions', map: mapPerson },
  attempts: { collection: 'quizstats', select: 'userId blockId completedAt percentage completionTime correctAnswers totalQuestions answers', attempt: 'quiz', scope: 'blockId' },
  trivia: { collection: 'triviastats', select: 'userId blockId completedAt success userAnswer promoCode', attempt: 'trivia', scope: 'blockId' },
  codes: { collection: 'promocodes', select: 'code quizId activated activatedBy activatedAt', map: row => mapVoucher(row), scope: 'quizId' },
  loyalty: { collection: 'loyaltypromocodes', select: 'code period activated activatedBy activatedAt createdAt', map: row => mapVoucher(row, true), scope: 'period' },
  activity: { collection: 'usernavigationpaths', select: 'userId blockId blockName action buttonId buttonText timestamp sessionId previousBlockId', map: event },
};

async function mapAttempts(db, type, rows) {
  if (!rows.length) return [];
  const byBot = new Map();
  for (const { botId, userId } of rows) {
    if (!byBot.has(botId)) byBot.set(botId, []);
    byBot.get(botId).push(userId);
  }
  const found = await db.collection('users').find({
    $or: [...byBot].map(([botId, userIds]) => ({ botId, userId: { $in: [...new Set(userIds)] } })),
  }, { projection: { botId: 1, userId: 1, firstName: 1, lastName: 1, username: 1 }, maxTimeMS: 8000 }).toArray();
  const people = new Map(found.map(row => [key(row.botId, id(row.userId)), mapPerson(row)]));
  return rows.map(row => mapAttempt(row, { type, person: people.get(key(row.botId, id(row.userId))) }));
}

export async function readArchive(db, params) {
  const collection = params.get('collection') || 'people';
  const botId = (params.get('botId') || '').trim();
  const scope = (params.get('scope') || '').trim();
  const query = (params.get('q') || '').trim().slice(0, 100);
  const requested = Number(params.get('page') || '1');
  if (!Object.hasOwn(tables, collection) || botId.length > 100 || scope.length > 100 || !Number.isSafeInteger(requested) || requested < 1) {
    throw new WorkspaceError(400, 'Некоректні фільтри архіву.');
  }
  const numeric = /^\d+$/.test(query) && Number.isSafeInteger(Number(query));
  if (collection === 'activity' && (!botId || !numeric)) return { items: [], total: 0, page: 1, pageSize };
  const config = tables[collection];
  const projection = Object.fromEntries(['botId', ...config.select.split(' ')].map(field => [field, 1]));
  const filter = botId ? { botId } : {};
  if (scope && config.scope) {
    filter[config.scope] = collection === 'loyalty' ? Object.keys(periodLabels).find(id => periodLabels[id] === scope) || scope : scope;
  }
  if (query) {
    const regex = new RegExp(literalRegex(query.replace(/^@/, '')), 'i');
    switch (collection) {
      case 'people':
        filter.$or = [{ firstName: regex }, { lastName: regex }, { username: regex }, ...(numeric ? [{ userId: Number(query) }] : [])];
        break;
      case 'codes':
      case 'loyalty':
        filter.$or = [{ code: regex }, ...(numeric ? [{ activatedBy: Number(query) }] : [])];
        break;
      default:
        if (numeric) filter.userId = Number(query);
        else if (scope && scope !== query) filter.$and = [{ blockId: query }];
        else filter.blockId = query;
    }
  }
  const source = db.collection(config.collection);
  const sort = collection === 'activity' ? { timestamp: -1 } : { _id: -1 };
  const total = Object.keys(filter).length ? await source.countDocuments(filter, { maxTimeMS: 8000 }) : await source.estimatedDocumentCount({ maxTimeMS: 8000 });
  const page = Math.min(requested, Math.max(1, Math.ceil(total / pageSize)));
  const cursor = source.find(filter, { projection, maxTimeMS: 8000 }).sort(sort).skip((page - 1) * pageSize).limit(pageSize);
  const rows = await cursor.toArray();
  const mapped = config.attempt ? await mapAttempts(db, config.attempt, rows) : rows.map(config.map);
  const items = mapped.map((row, index) => ({ ...row, recordId: id(rows[index]._id) }));
  return { items, total, page, pageSize };
}
