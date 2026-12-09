class StudioRequestError extends Error {
  constructor(status, body) {
    super(typeof body?.error === 'string' ? body.error : 'Не вдалося виконати запит до сервера.');
    this.status = status;
    this.blockId = body?.blockId;
  }
}

export function createStudioApi(fetcher = fetch) {
  let csrfToken;

  async function request(path, { method = 'GET', json, body, signal } = {}) {
    const headers = new Headers({ 'X-Requested-With': 'admin-ui' });
    if (json) headers.set('Content-Type', 'application/json');
    if (method !== 'GET' && csrfToken) headers.set('X-CSRF-Token', csrfToken);
    const deadline = AbortSignal.timeout(body ? 120000 : 30000);
    const response = await fetcher('/api' + path, {
      method, headers, credentials: 'same-origin', cache: 'no-store',
      body: json ? JSON.stringify(json) : body,
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new StudioRequestError(response.status, result);
    if (!result) throw new StudioRequestError(502);
    return result;
  }

  const botPath = id => '/studio/bots/' + encodeURIComponent(id);
  const asWorkspace = ({ bot, revision, restartPending }) => ({ revision, restartPending, data: { schemaVersion: 2, bots: [bot] } });

  return {
    async list(signal) {
      const session = await request('/auth/me', { signal });
      csrfToken = session.csrfToken;
      if (!csrfToken || session.user?.mustChangePassword) throw new StudioRequestError(401);
      const { bots } = await request('/studio/bots', { signal });
      return bots;
    },
    async load(id, signal) {
      return asWorkspace(await request(botPath(id), { signal }));
    },
    save(id, { blocks, archivedCampaigns }, revision) {
      return request(botPath(id) + '/draft', { method: 'PUT', json: { revision, blocks, archivedCampaigns: archivedCampaigns ?? {} } });
    },
    async publish(id, revision) {
      return asWorkspace(await request(botPath(id) + '/publish', { method: 'POST', json: { revision } }));
    },
    results(id, blockId, page, signal) {
      return request(botPath(id) + '/results/' + encodeURIComponent(blockId) + '?' + new URLSearchParams({ page }), { signal });
    },
    async upload(file) {
      const body = new FormData();
      body.append('media', file);
      const result = await request('/upload-media', { method: 'POST', body });
      return { id: result.file.filename, filename: result.file.filename, name: result.file.originalname,
        type: result.file.mimetype, size: result.file.size, url: result.file.path };
    },
  };
}

export const studioApi = createStudioApi();
