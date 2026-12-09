import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import { restoreFlowThumbnails } from './restore-flow-thumbnails.js';

const compress = promisify(gzip);
const decompress = promisify(gunzip);
const key = 'working-copy';
const lists = ['bots', 'people', 'attempts', 'codes', 'giveaways', 'team', 'events', 'activity', 'outbox'];
const dictionaries = ['loyalty', 'checks'];
const own = (value, property) => Object.hasOwn(value, property);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export class WorkspaceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function validateChanges(changes) {
  if (!isRecord(changes) || !Object.keys(changes).length ||
    !Object.entries(changes).every(([field, value]) =>
      (lists.includes(field) && Array.isArray(value)) || (dictionaries.includes(field) && isRecord(value)))) {
    throw new WorkspaceError(400, 'Невідоме або некоректне поле робочої копії.');
  }
  if (own(changes, 'bots') && changes.bots.some(bot =>
    !isRecord(bot) || typeof bot.id !== 'string' ||
    (bot.demoToken && !/^(?:test-\d+|demo_[a-z\d_-]{4,60})$/i.test(bot.demoToken)) ||
    ['token', 'botToken', 'telegramToken'].some(field => own(bot, field)))) {
    throw new WorkspaceError(400, 'У робочій копії дозволено лише тестові ключі ботів.');
  }
}

export function workspaceStore(collection, project) {
  let baselinePromise;
  const baseline = () => baselinePromise ??= project().catch(error => {
    baselinePromise = undefined;
    throw error;
  });

  async function readRecord() {
    const current = await collection.findOne({ _id: key });
    if (current) return current;
    try {
      await collection.insertOne({ _id: key, revision: 0, fields: {} });
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    return collection.findOne({ _id: key });
  }

  async function read() {
    const [seed, current] = await Promise.all([baseline(), readRecord()]);
    const entries = await Promise.all(Object.entries(current.fields).map(async ([name, bytes]) => {
      const decoded = await decompress(bytes);
      return [name, JSON.parse(decoded.toString('utf8'))];
    }));
    const changes = Object.fromEntries(entries);
    if (changes.bots) changes.bots = restoreFlowThumbnails(changes.bots, seed.bots);
    return { revision: current.revision, data: { ...seed, ...changes } };
  }

  async function update(revision, changes) {
    validateChanges(changes);
    const current = await readRecord();
    if (current.revision !== revision) throw new WorkspaceError(409, 'Робочу копію вже змінено в іншій вкладці.');
    const fields = { ...current.fields };
    for (const [name, value] of Object.entries(changes)) {
      fields[name] = await compress(JSON.stringify(value));
    }
    const bytes = Object.values(fields).reduce((sum, value) => sum + value.length, 0);
    if (bytes > 15 * 1024 * 1024) throw new WorkspaceError(413, 'Робоча копія перевищує ліміт збереження.');
    return write(revision, fields);
  }

  async function write(revision, fields) {
    const result = await collection.updateOne({ _id: key, revision }, { $set: { fields }, $inc: { revision: 1 } });
    if (!result.matchedCount) throw new WorkspaceError(409, 'Робочу копію вже змінено в іншій вкладці.');
    return { revision: revision + 1 };
  }

  async function reset(revision) {
    const seed = await baseline();
    return { ...await write(revision, {}), data: seed };
  }

  return { read, update, reset };
}
