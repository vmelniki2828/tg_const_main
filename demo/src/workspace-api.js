const endpoint = '/api/workspace';
const requestDeadline = 30000;

class WorkspaceRequestError extends Error {
  constructor(status, message) {
    super(message || 'Не вдалося виконати запит до локальної копії.');
    this.status = status;
  }
}

async function request(path, { method = 'GET', payload, signal } = {}) {
  const deadline = AbortSignal.timeout(requestDeadline);
  const response = await fetch(endpoint + path, {
    method,
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    ...(payload && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new WorkspaceRequestError(response.status, typeof body?.error === 'string' ? body.error : '');
  }
  return response.json();
}

export const workspaceApi = {
  load: signal => request('', { signal }),
  save: (changes, revision) => request('', { method: 'PATCH', payload: { changes, revision } }),
  reset: revision => request('/reset', { method: 'POST', payload: { revision } }),
};

export function loadArchive({ collection, botId, q, page, scope = '' }, signal) {
  const query = new URLSearchParams({ collection, botId, q, page, scope });
  return request('/archive?' + query, { signal });
}

export function loadSnapshotSummary({ start, end, bot }, signal) {
  const params = new URLSearchParams({ start, end });
  if (bot) params.set('bot', bot);
  return request('/summary?' + params, { signal });
}

export function archiveHref(collection, botId = '', q = '', scope = '') {
  const query = new URLSearchParams({ collection, botId, q });
  if (scope) query.set('scope', scope);
  return '#archive?' + query;
}
