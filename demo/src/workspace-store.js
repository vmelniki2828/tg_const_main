import { readWorkspace, saveWorkspace } from './local-store.js';
import { workspaceApi } from './workspace-api.js';

function observable(initial) {
  let snapshot = initial;
  const listeners = new Set();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    update(patch) {
      snapshot = { ...snapshot, ...patch };
      for (const listener of listeners) listener();
    },
  };
}

export function createBrowserWorkspace() {
  const store = observable({ state: readWorkspace(), phase: 'ready', save: 'saved' });
  return {
    ...store,
    change(updater) {
      const { state } = store.getSnapshot();
      const next = updater(state);
      if (next === state) return false;
      let save = 'saved';
      try { saveWorkspace(next); }
      catch { save = 'storage-error'; }
      store.update({ state: next, save });
      return true;
    },
  };
}

export function createRemoteWorkspace({ api = workspaceApi, delay = 500 } = {}) {
  const store = observable({ state: null, phase: 'loading', save: 'saved' });
  let revision;
  let pending = {};
  let timer;
  let writing = false;
  let currentWrite;
  let loading = false;
  let committing = false;

  function stopTimer() {
    clearTimeout(timer);
    timer = undefined;
  }

  function schedule() {
    if (timer || writing || loading) return;
    timer = setTimeout(flush, delay);
  }

  function flush() {
    stopTimer();
    if (loading || writing || store.getSnapshot().save === 'conflict' || !Object.keys(pending).length) return;
    writing = true;
    const changes = pending;
    pending = {};
    store.update({ save: 'saving' });
    currentWrite = write(changes);
    return currentWrite;
  }

  async function write(changes) {
    try {
      const response = await api.save(changes, revision);
      confirmRevision(response.revision);
      revision = response.revision;
    } catch (error) {
      pending = { ...changes, ...pending };
      store.update({ save: error.status === 409 ? 'conflict' : 'save-error' });
      return;
    } finally {
      writing = false;
    }
    if (Object.keys(pending).length) schedule();
    else store.update({ save: 'saved' });
  }

  async function replace(read, phase, signal) {
    if (loading || writing || committing) return false;
    stopTimer();
    loading = true;
    store.update({ phase, requestError: false });
    try {
      const next = await read();
      if (signal?.aborted) return false;
      confirmWorkspace(next);
      revision = next.revision;
      pending = {};
      store.update({ state: next.data, phase: 'ready', save: 'saved' });
      return true;
    } catch (error) {
      if (!signal?.aborted) {
        store.update({
          phase: store.getSnapshot().state ? 'ready' : 'load-error',
          requestError: error.status === 503 ? error.message : true,
          ...(error.status === 409 && { save: 'conflict' }),
        });
      }
      return false;
    } finally {
      loading = false;
    }
  }

  async function settle() {
    while (writing || Object.keys(pending).length) {
      const { save } = store.getSnapshot();
      if (loading || save === 'conflict' || save === 'save-error') return false;
      await (writing ? currentWrite : flush());
    }
    return !loading && store.getSnapshot().save === 'saved';
  }

  async function commit(operation) {
    if (loading || committing) return false;
    committing = true;
    store.update({ committing: true });
    try {
      if (!await settle()) return false;
      const next = await operation(revision);
      confirmWorkspace(next);
      revision = next.revision;
      store.update({ state: next.data, save: 'saved' });
      return true;
    } catch (error) {
      if (error.status === 409) store.update({ save: 'conflict' });
      throw error;
    } finally {
      committing = false;
      store.update({ committing: false });
    }
  }

  return {
    ...store,
    load: signal => replace(() => api.load(signal), 'loading', signal),
    reset: () => store.getSnapshot().save === 'saved' && replace(() => api.reset(revision), 'resetting'),
    retry: flush,
    settle,
    commit,
    change(updater) {
      const { state, save } = store.getSnapshot();
      if (!state || loading || committing) return false;
      const next = updater(state);
      if (next === state) return false;
      const changes = Object.entries(next).filter(([key, value]) => value !== state[key]);
      if (!changes.length) return false;
      Object.assign(pending, Object.fromEntries(changes));
      store.update({ state: next, save: save === 'saved' ? 'saving' : save });
      if (save !== 'conflict' && save !== 'save-error') schedule();
      return true;
    },
  };
}

function confirmWorkspace(next) {
  confirmRevision(next.revision);
  if (next.data?.schemaVersion !== 2 || !Array.isArray(next.data.bots)) throw new Error('Unexpected workspace response');
}

function confirmRevision(revision) {
  if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('Unexpected workspace revision');
}
