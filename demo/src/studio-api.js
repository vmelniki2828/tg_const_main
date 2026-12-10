class StudioRequestError extends Error {
  constructor(status, body) {
    super(typeof body?.error === 'string' ? body.error : 'Не вдалося виконати запит до сервера.');
    this.status = status;
    this.blockId = body?.blockId;
    this.code = body?.code;
    this.saved = body?.saved === true;
  }
}

export function createStudioApi(fetcher = fetch) {
  let csrfToken;
  let generation = 0;
  const sessionListeners = new Set();

  function setSession(session) {
    csrfToken = session?.csrfToken;
    generation++;
    for (const listener of sessionListeners) listener(session?.user ?? null);
    return session?.user ?? null;
  }

  async function request(path, { method = 'GET', json, body, signal, timeout, responseType } = {}) {
    const started = generation;
    const headers = new Headers({ 'X-Requested-With': 'admin-ui' });
    if (json !== undefined) headers.set('Content-Type', 'application/json');
    if (method !== 'GET' && csrfToken) headers.set('X-CSRF-Token', csrfToken);
    const deadline = AbortSignal.timeout(timeout ?? (body ? 120000 : 30000));
    const response = await fetcher('/api' + path, {
      method, headers, credentials: 'same-origin', cache: 'no-store',
      body: json === undefined ? body : JSON.stringify(json),
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
    if (response.ok && responseType === 'blob') return response.blob();
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      if (started === generation && response.status === 401 && path !== '/auth/login') setSession(null);
      if (started === generation && result?.code === 'PASSWORD_CHANGE_REQUIRED') {
        const session = await request('/auth/me', { signal });
        if (started === generation) setSession(session);
      }
      throw new StudioRequestError(response.status, result);
    }
    if (!result) throw new StudioRequestError(502);
    return result;
  }

  const botPath = id => '/studio/bots/' + encodeURIComponent(id);
  const asWorkspace = ({ bot, revision, restartPending }) => ({ revision, restartPending, data: { schemaVersion: 2, bots: [bot] } });
  async function session(signal) {
    const started = generation;
    const value = await request('/auth/me', { signal });
    return started === generation && !signal?.aborted ? setSession(value) : null;
  }

  return {
    request,
    session,
    subscribeSession(listener) {
      sessionListeners.add(listener);
      return () => sessionListeners.delete(listener);
    },
    async login(json) {
      return setSession(await request('/auth/login', { method: 'POST', json }));
    },
    async changePassword(json) {
      return setSession(await request('/auth/password', { method: 'POST', json }));
    },
    async logout() {
      await request('/auth/logout', { method: 'POST' });
      setSession(null);
    },
    async list(signal, { authenticated = false } = {}) {
      if (!authenticated) {
        const user = await session(signal);
        if (!user || user.mustChangePassword) throw new StudioRequestError(401);
      }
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
    referralChannels(signal) {
      return request('/studio/referrals/channels', { signal });
    },
    searchReferrals(json, signal) {
      return request('/studio/referrals/search', { method: 'POST', json, signal });
    },
    referralReference(chatId, linkId, signal) {
      return request('/studio/referrals/reference?' + new URLSearchParams({ chatId, linkId }), { signal });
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
