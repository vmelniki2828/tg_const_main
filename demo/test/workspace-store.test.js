import assert from 'node:assert/strict';
import test from 'node:test';
import { workspaceStore } from '../server/workspace-store.js';

function fixture() {
  let record;
  const collection = {
    findOne: async () => record,
    insertOne: async value => {
      if (record) throw Object.assign(new Error('Duplicate'), { code: 11000 });
      record = value;
    },
    updateOne: async (filter, update) => {
      if (record.revision !== filter.revision) return { matchedCount: 0 };
      record = { ...record, ...update.$set, revision: record.revision + update.$inc.revision };
      return { matchedCount: 1 };
    },
  };
  const baseline = { bots: [{ id: 'a', demoToken: 'test-1' }], people: [{ id: '1' }], archive: { daily: [] } };
  return { store: workspaceStore(collection, async () => baseline), baseline };
}

test('working edits persist as fields alongside the untouched import and reset restores the import', async () => {
  const { store, baseline } = fixture();
  assert.deepEqual(await store.read(), { revision: 0, data: baseline });
  assert.deepEqual(await store.update(0, { bots: [{ id: 'a', name: 'edited', demoToken: 'test-1' }] }), { revision: 1 });
  await store.update(1, { checks: { a: { state: 'running' } } });
  const edited = await store.read();
  assert.equal(edited.data.bots[0].name, 'edited');
  assert.equal(edited.data.checks.a.state, 'running');
  assert.equal(edited.data.people[0].id, '1');
  assert.deepEqual(await store.reset(2), { revision: 3, data: baseline });
  assert.deepEqual(await store.read(), { revision: 3, data: baseline });
});

test('concurrent writes and stale reset cannot overwrite a newer revision', async () => {
  const { store } = fixture();
  const outcomes = await Promise.allSettled([store.update(0, { events: [] }), store.update(0, { attempts: [] })]);
  assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find(outcome => outcome.status === 'rejected').reason.status, 409);
  await assert.rejects(store.reset(0), error => error.status === 409);
  assert.equal((await store.read()).revision, 1);
});

test('archive metadata and live Telegram credentials cannot be written through workspace edits', async () => {
  const { store } = fixture();
  await assert.rejects(store.update(0, { archive: {} }), error => error.status === 400);
  await assert.rejects(store.update(0, { bots: [{ id: 'a', token: 'placeholder' }] }), error => error.status === 400);
  assert.equal((await store.read()).revision, 0);
});
