'use strict';

const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { readFile } = require('node:fs/promises');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const { createInterface } = require('node:readline');
const { pipeline } = require('node:stream/promises');
const { createGunzip } = require('node:zlib');

const { MongoClient, BSON } = createRequire(join(__dirname, '../demo/package.json'))('mongodb');
const TARGET = 'mongodb://127.0.0.1:27178/tg_const_main_clone?directConnection=true';
const TELEGRAM_TOKEN = /\d{5,20}:[A-Za-z0-9_-]{20,100}/;
const BATCH_SIZE = 1000;

async function importRecords(db, input) {
  const meta = await db.createCollection('_brandbot_snapshot');
  const lines = createInterface({ input, crlfDelay: Infinity });
  const counts = {};
  const indexGroups = [];
  let source, completed, collection, batch = [], count = 0;

  async function flush() {
    if (!batch.length) return;
    await collection.insertMany(batch);
    count += batch.length;
    batch = [];
  }
  async function closeCollection() {
    if (!collection) return;
    await flush();
    counts[collection.collectionName] = count;
    console.log('Imported ' + collection.collectionName + ' ' + count);
  }

  for await (const line of lines) {
    if (completed || TELEGRAM_TOKEN.test(line)) throw Error('Snapshot content rejected');
    const record = JSON.parse(line);
    if (!source) {
      source = BSON.EJSON.deserialize(record);
      if (source.source !== 'tg_const_main' || source.format !== 1) throw Error('Unexpected snapshot format');
    } else if (record.collection) {
      const name = record.collection;
      if (!/^[a-z][a-z0-9_]+$/.test(name) || Object.hasOwn(counts, name) || name === 'admin_sessions') {
        throw Error('Unexpected source collection');
      }
      await closeCollection();
      collection = await db.createCollection(name);
      count = 0;
      // An archival test copy must not expire historical records on its own.
      const indexes = BSON.EJSON.deserialize(record.indexes).filter(index => index.name !== '_id_')
        .map(({ v, ns, expireAfterSeconds, ...index }) => index);
      indexGroups.push({ collection, indexes });
    } else if (record.document && collection) {
      const document = BSON.EJSON.deserialize(record.document, { relaxed: false });
      if (collection.collectionName === 'bots' && !/^test-\d+$/.test(document.token)) {
        throw Error('Unexpected bot token');
      }
      if (collection.collectionName === 'adminaccounts' && (document.isActive || document.passwordHash)) {
        throw Error('Unexpected admin credential');
      }
      batch.push(document);
      if (batch.length >= BATCH_SIZE) await flush();
    } else if (record.complete === true) {
      await closeCollection();
      const expected = BSON.EJSON.deserialize(record.counts);
      if (Object.keys(counts).length !== Object.keys(expected).length ||
        Object.keys(counts).some(name => counts[name] !== expected[name])) {
        throw Error('Snapshot counts did not match');
      }
      completed = true;
    } else {
      throw Error('Unexpected snapshot record');
    }
  }

  if (!completed || !counts.bots) throw Error('Incomplete snapshot');
  await verifySanitization(db, counts.bots);
  for (const { collection, indexes } of indexGroups) {
    if (indexes.length) await collection.createIndexes(indexes);
  }
  await meta.insertOne({ source: source.source, exportedAt: source.exportedAt, importedAt: new Date(), counts },
    { writeConcern: { j: true } });
  return counts;
}

async function verifySanitization(db, botCount) {
  const [tokens, unsafeAccount, hasSessions] = await Promise.all([
    db.collection('bots').distinct('token'),
    db.collection('adminaccounts').findOne({
      $or: [{ passwordHash: { $exists: true } }, { isActive: true }],
    }, { projection: { _id: 1 } }),
    db.listCollections({ name: 'admin_sessions' }, { nameOnly: true }).hasNext(),
  ]);
  if (tokens.length !== botCount || tokens.some(token => !/^test-\d+$/.test(token))) {
    throw Error('Bot token placeholders did not match');
  }
  if (unsafeAccount || hasSessions) throw Error('Unexpected administrator credentials or sessions');
}

async function verifySnapshot(db) {
  const snapshot = await db.collection('_brandbot_snapshot').findOne({ source: 'tg_const_main' });
  if (!snapshot?.counts?.bots) throw Error('Snapshot has no verified completion record');
  for (const [name, expected] of Object.entries(snapshot.counts)) {
    if (await db.collection(name).estimatedDocumentCount() !== expected) {
      throw Error('Local collection count differs from the snapshot: ' + name);
    }
  }
  await verifySanitization(db, snapshot.counts.bots);
  console.log('Verified local snapshot: ' + JSON.stringify(snapshot.counts));
}

async function main() {
  const host = process.argv[2];
  const verify = host === '--verify';
  if (!verify && (!host || !/^(?:[a-z_][a-z0-9_-]*@)?[a-z0-9][a-z0-9.-]+$/i.test(host))) {
    throw Error('Usage: node ops/pull-production-snapshot.cjs <SSH host or config alias | --verify>');
  }
  const client = new MongoClient(TARGET, { serverSelectionTimeoutMS: 4000 });
  let ssh;
  try {
    await client.connect();
    const db = client.db();
    if (verify) { await verifySnapshot(db); return; }
    if (await db.listCollections({}, { nameOnly: true }).hasNext()) {
      throw Error('Local database is not empty. Use a fresh clone volume for a new export.');
    }
    const exporter = await readFile(join(__dirname, 'export-production-snapshot.cjs'));
    ssh = spawn('ssh', [
      '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10',
      host, 'docker exec -i -e NODE_NO_WARNINGS=1 tg_const_main-backend-1 nice -n 10 node --max-old-space-size=256 -',
    ], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    const exited = once(ssh, 'close').then(([code]) => {
      if (code !== 0) throw Error('Production SSH read failed');
    });
    const scriptSent = pipeline([exporter], ssh.stdin);
    const stream = createGunzip();
    const transferred = pipeline(ssh.stdout, stream);
    const [counts] = await Promise.all([importRecords(db, stream), exited, scriptSent, transferred]);
    console.log('Verified local snapshot, collections: ' + Object.keys(counts).length);
  } finally {
    if (ssh && ssh.exitCode === null) ssh.kill();
    await client.close();
  }
}

if (require.main === module) main().catch(error => {
  const detail = error.constructor === Error && !error.code ? error.message : error.code || error.name;
  console.error('Snapshot failed: ' + detail);
  process.exitCode = 1;
});

module.exports = { importRecords };
