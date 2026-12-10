let worker;
let sequence = 0;
const callbacks = new Map();

export function requestFlowWork(task, blocks, complete, fail = () => {}) {
  const id = ++sequence;
  const cancel = () => { callbacks.delete(id); };
  try {
    if (!worker) {
      worker = new Worker(new URL('./flow-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        const callback = callbacks.get(data.id);
        callbacks.delete(data.id);
        if (data.failed) callback?.fail();
        else callback?.complete(data.result);
      };
      worker.onerror = () => {
        worker.terminate();
        worker = undefined;
        const pending = [...callbacks.values()];
        callbacks.clear();
        for (const callback of pending) callback.fail();
      };
    }
    callbacks.set(id, { complete, fail });
    worker.postMessage({ id, task, blocks });
  } catch {
    cancel();
    fail();
  }
  return cancel;
}
