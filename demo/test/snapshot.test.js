import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import { cleanDocument, tokenReplacer } from '../../ops/export-production-snapshot.cjs';
import { importRecords } from '../../ops/pull-production-snapshot.cjs';

const telegramLike = '12345678:' + 'A'.repeat(31);

test('snapshot export substitutes bot tokens recursively and preserves BSON identities', () => {
  const _id = new ObjectId();
  const started = new Date();
  const bot = { _id, token: telegramLike, isActive: true };
  const clean = cleanDocument('bots', {
    ...bot,
    started,
    data: [{ token: telegramLike, url: 'https://example.test/' + telegramLike }],
  }, tokenReplacer([bot]), new Map([[String(_id), 'test-1']]));

  assert.deepEqual(clean, {
    _id, started, token: 'test-1', isActive: true, data: [{ url: 'https://example.test/test-1' }],
  });
});

test('snapshot export makes administrator accounts inactive and omits credential fields', () => {
  const original = { login: 'test-admin', isActive: true, sessionVersion: 1, passwordHash: 'test-hash' };
  assert.deepEqual(cleanDocument('adminaccounts', original, value => value, new Map()), {
    login: 'test-admin', isActive: false, mustChangePassword: true,
  });
});

test('snapshot import rejects a Telegram-shaped secret before inserting its document', async () => {
  let writes = 0;
  const db = {
    createCollection: async collectionName => ({
      collectionName,
      insertMany: async () => { writes++; },
    }),
  };
  const input = Readable.from([
    { source: 'tg_const_main', format: 1 },
    { collection: 'bots', indexes: [] },
    { document: { token: 'test-1', data: [telegramLike] } },
  ].map(line => JSON.stringify(line) + '\n'));

  await assert.rejects(importRecords(db, input), /Snapshot content rejected/);
  assert.equal(writes, 0);
});
