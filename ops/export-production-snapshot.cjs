'use strict';

// Sent to Node on the production host over stdin by pull-production-snapshot.cjs.
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { createGzip } = require('node:zlib');

const SOURCE_DB = 'tg_const_main';
const TELEGRAM_TOKEN = /\d{5,20}:[A-Za-z0-9_-]{20,100}/g;
const SECRET_FIELD = /^(?:bot.?token|telegram.?token|token|access.?token|refresh.?token|password(?:.?hash)?|secret|client.?secret|session.?secret|api.?key|webhook.?secret)$/i;

function tokenReplacer(bots) {
  const aliases = new Map();
  for (const [index, bot] of bots.entries()) {
    if (typeof bot.token === 'string' && bot.token) aliases.set(bot.token, 'test-' + (index + 1));
  }
  const tokens = [...aliases.keys()].sort((a, b) => b.length - a.length);
  const literal = tokens.map(value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp([...literal, TELEGRAM_TOKEN.source].join('|'), 'g');
  return value => value.replace(pattern, token => aliases.get(token) || 'test-redacted');
}

function sanitize(value, replaceToken) {
  if (typeof value === 'string') return replaceToken(value);
  if (Array.isArray(value)) return value.map(item => sanitize(item, replaceToken));
  if (value == null || Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([field]) => !SECRET_FIELD.test(field))
    .map(([field, item]) => [replaceToken(field), sanitize(item, replaceToken)]));
}

function cleanDocument(name, source, replaceToken, botAliases) {
  const document = sanitize(source, replaceToken);
  if (name === 'bots') document.token = botAliases.get(String(source._id));
  if (name === 'adminaccounts') {
    document.isActive = false;
    document.mustChangePassword = true;
    delete document.sessionVersion;
  }
  return document;
}

async function* exportRecords(db, ejson) {
  const bots = await db.collection('bots').find({}, {
    projection: { token: 1 }, sort: { _id: 1 }, maxTimeMS: 15000,
  }).toArray();
  const botAliases = new Map(bots.map((bot, index) => [String(bot._id), 'test-' + (index + 1)]));
  const replaceToken = tokenReplacer(bots);
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  const bySize = new Map();
  for (const { name, type } of collections) {
    if (type === 'collection' && name !== 'admin_sessions' && !name.startsWith('system.')) {
      bySize.set(name, await db.collection(name).estimatedDocumentCount({ maxTimeMS: 15000 }));
    }
  }
  const encode = item => ejson.stringify(item, { relaxed: false }) + '\n';
  yield encode({ source: SOURCE_DB, format: 1, exportedAt: new Date() });
  const counts = {};
  for (const name of [...bySize.keys()].sort((a, b) => bySize.get(a) - bySize.get(b))) {
    const collection = db.collection(name);
    const indexes = await collection.indexes();
    yield encode({ collection: name, indexes });
    let count = 0;
    for await (const document of collection.find({}, { batchSize: 1000, promoteValues: false })) {
      const clean = cleanDocument(name, document, replaceToken, botAliases);
      if (name === 'bots' && !/^test-\d+$/.test(clean.token)) throw Error('Bot list changed during export');
      yield encode({ document: clean });
      count++;
    }
    counts[name] = count;
    console.error('Exported ' + name + ' ' + count);
  }
  yield encode({ complete: true, counts });
}

async function main() {
  const { MongoClient, BSON } = require('mongoose').mongo;
  const uri = process.env.MONGO_URI;
  const client = new MongoClient(uri, {
    maxPoolSize: 1, serverSelectionTimeoutMS: 5000, readPreference: 'primary',
  });
  try {
    await client.connect();
    const db = client.db();
    if (db.databaseName !== SOURCE_DB) throw Error('Unexpected source database');
    await pipeline(Readable.from(exportRecords(db, BSON.EJSON)), createGzip({ level: 1 }), process.stdout);
  } finally {
    await client.close();
  }
}

if (require.main === module || process.argv[1] === '-') main().catch(error => {
  console.error('Production export failed (' + (error.code || error.name) + ')');
  process.exitCode = 1;
});

module.exports = { cleanDocument, tokenReplacer };
