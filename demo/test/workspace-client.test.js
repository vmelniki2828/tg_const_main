import assert from 'node:assert/strict';
import test from 'node:test';
import { createRemoteWorkspace } from '../src/workspace-store.js';

const imported = { schemaVersion: 2, bots: [{ id: 'imported', name: 'Imported' }], archive: { description: 'Metadata' } };
const createStore = api => createRemoteWorkspace({ api, delay: 60000 });
const saveName = (store, name) => store.change(state => ({ ...state, bots: [{ ...state.bots[0], name }] }));

test('the remote store coalesces modified fields and preserves edits made while saving', async () => {
  const { promise, resolve } = Promise.withResolvers();
  const calls = [];
  const store = createStore({
    load: async () => ({ data: imported, revision: 3 }),
    save: (changes, revision) => {
      calls.push({ changes, revision });
      return calls.length === 1 ? promise : Promise.resolve({ revision: revision + 1 });
    },
  });
  assert.equal(await store.load(), true);
  assert.equal(store.change(state => ({ ...state })), false);
  saveName(store, 'First');
  saveName(store, 'Second');
  const writing = store.retry();
  saveName(store, 'Latest');
  assert.equal(await store.reset(), false);
  resolve({ revision: 4 });
  await writing;
  await store.retry();
  assert.deepEqual(calls, [
    { changes: { bots: [{ id: 'imported', name: 'Second' }] }, revision: 3 },
    { changes: { bots: [{ id: 'imported', name: 'Latest' }] }, revision: 4 },
  ]);
  assert.equal(store.getSnapshot().save, 'saved');
});

test('retry reuses pending changes and a revision conflict requires reloading the copy', async () => {
  let serverRevision = 1;
  let apiFailure = Object.assign(new Error('Unavailable'), { status: 503 });
  const store = createStore({
    load: async () => ({ data: imported, revision: serverRevision }),
    save: async (_, revision) => {
      if (apiFailure) throw apiFailure;
      if (revision !== serverRevision) throw Object.assign(new Error('Conflict'), { status: 409 });
      return { revision: ++serverRevision };
    },
  });
  await store.load();
  saveName(store, 'First');
  await store.retry();
  assert.equal(store.getSnapshot().save, 'save-error');
  saveName(store, 'Second');
  apiFailure = null;
  await store.retry();
  assert.equal(store.getSnapshot().save, 'saved');
  serverRevision++;
  saveName(store, 'Conflict');
  await store.retry();
  assert.equal(store.getSnapshot().save, 'conflict');
  assert.equal(store.getSnapshot().state.bots[0].name, 'Conflict');
  assert.equal(await store.load(), true);
  assert.equal(store.getSnapshot().state.bots[0].name, 'Imported');
  assert.equal(store.getSnapshot().save, 'saved');
});

test('publication waits for in-flight and queued draft writes and does not overwrite new edits', async () => {
  const { promise, resolve } = Promise.withResolvers();
  const saves = [];
  const store = createStore({
    load: async () => ({ data: imported, revision: 3 }),
    save: (changes, revision) => {
      saves.push([changes.bots[0].name, revision]);
      return saves.length === 1 ? promise : Promise.resolve({ revision: revision + 1 });
    },
  });
  await store.load();
  saveName(store, 'First');
  const first = store.retry();
  saveName(store, 'Latest');
  let publishedRevision;
  const publication = store.commit(async revision => {
    publishedRevision = revision;
    return { data: { ...imported, bots: [{ id: 'imported', name: 'Latest' }] }, revision: revision + 1 };
  });
  assert.equal(publishedRevision, undefined);
  assert.equal(saveName(store, 'Late edit during publication'), false);
  resolve({ revision: 4 });
  await first;
  assert.equal(await publication, true);
  assert.deepEqual(saves, [['First', 3], ['Latest', 4]]);
  assert.equal(publishedRevision, 5);
  assert.equal(store.getSnapshot().state.bots[0].name, 'Latest');
});
