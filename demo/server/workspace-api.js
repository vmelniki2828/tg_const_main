import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { MongoClient } from 'mongodb';
import { readArchive } from './archive.js';
import { loadWorkspace } from './projection/index.js';
import { snapshotSummary } from './snapshot-summary.js';
import { readFlowThumbnail } from './flow-thumbnails.js';
import { WorkspaceError, workspaceStore } from './workspace-store.js';

const compress = promisify(gzip);
const maxBody = 24 * 1024 * 1024;
const hostPattern = /^(?:127\.0\.0\.1|localhost|\[::1\]):\d+$/;
const apiRoot = '/api/workspace';

async function readBody(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new WorkspaceError(415, 'Очікується запит у форматі JSON.');
  }
  const parts = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBody) {
      request.resume();
      throw new WorkspaceError(413, 'Запит перевищує ліміт розміру.');
    }
    parts.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(parts).toString('utf8')); }
  catch { throw new WorkspaceError(400, 'Некоректний JSON.'); }
  if (!body || !Number.isSafeInteger(body.revision) || body.revision < 0) {
    throw new WorkspaceError(400, 'Потрібна поточна ревізія робочої копії.');
  }
  return body;
}

async function reply(request, response, status, data) {
  const json = JSON.stringify(data);
  const compressed = json.length >= 16384 && /(?:^|[ ,])gzip(?:,|\s|$)/i.test(request.headers['accept-encoding'] || '');
  const bytes = compressed ? await compress(json) : Buffer.from(json);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': bytes.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(compressed ? { 'Content-Encoding': 'gzip' } : {}),
  });
  response.end(bytes);
}

export function createWorkspaceApi(connect) {
  return async (request, response, next) => {
    const path = request.url.split('?', 1)[0];
    if (path !== apiRoot && !path.startsWith(apiRoot + '/')) { next(); return; }

    try {
      const host = request.headers.host || '';
      const origin = request.headers.origin;
      if (!hostPattern.test(host) || (origin && origin !== 'http://' + host) ||
        ['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])) {
        throw new WorkspaceError(403, 'Робоча копія доступна з локального інтерфейсу.');
      }

      const method = request.method;
      const get = method === 'GET';
      const thumbnails = apiRoot + '/thumbnails/';
      if (get && path.startsWith(thumbnails)) {
        const image = await readFlowThumbnail(path.slice(thumbnails.length));
        if (!image) throw new WorkspaceError(404, 'Мініатюра відсутня.');
        response.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': image.length,
          'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
        response.end(image);
        return;
      }
      const patch = path === apiRoot && method === 'PATCH';
      const reset = path === apiRoot + '/reset' && method === 'POST';
      const archive = path === apiRoot + '/archive' && get;
      const summary = path === apiRoot + '/summary' && get;
      if (!(patch || reset || archive || summary || (path === apiRoot && get))) {
        throw new WorkspaceError(404, 'Невідомий маршрут робочої копії.');
      }
      const body = patch || reset ? await readBody(request) : null;
      const { db, store } = await connect();
      const params = new URL(request.url, 'http://' + host).searchParams;
      let result;
      if (archive) result = await readArchive(db, params);
      else if (summary) result = await snapshotSummary(db, params);
      else if (patch) result = await store.update(body.revision, body.changes);
      else if (reset) result = await store.reset(body.revision);
      else result = await store.read();
      await reply(request, response, 200, result);
    } catch (error) {
      if (!(error instanceof WorkspaceError)) console.error('Workspace request failed:', error.name, error.code ?? '');
      const status = error instanceof WorkspaceError ? error.status : error.code === 50 ? 504 : 500;
      const message = error instanceof WorkspaceError ? error.message : status === 504
        ? 'Пошук тривав надто довго. Уточніть фільтри.' : 'Не вдалося прочитати або зберегти локальну копію.';
      await reply(request, response, status, { error: message });
    }
  };
}

export function localMongoWorkspace({ database = 'tg_const_main_clone', port = 27178 } = {}) {
  if (!/^tg_const_main_clone(?:_[a-z0-9_]+)?$/.test(database) || !Number.isInteger(port) || port < 1024 || port > 65535 || port === 27017) {
    throw new Error('Workspace requires a dedicated loopback Mongo port and clone database name.');
  }
  const client = new MongoClient('mongodb://127.0.0.1:' + port, {
    directConnection: true, serverSelectionTimeoutMS: 3500, promoteBuffers: true,
  });
  let pending;
  function connect() {
    return pending ??= (async () => {
      await client.connect();
      const db = client.db(database);
      const bots = db.collection('bots');
      const [snapshot, count, unsafeBot] = await Promise.all([
        db.collection('_brandbot_snapshot').findOne({ source: 'tg_const_main' }),
        bots.countDocuments(),
        bots.findOne({ token: { $not: /^test-\d+$/ } }, { projection: { _id: 1 } }),
      ]);
      if (!snapshot || !count || count !== snapshot.counts?.bots || unsafeBot) {
        throw new WorkspaceError(503, 'Локальну копію ще не підготовлено або в ній є ключі, відмінні від test-N.');
      }
      return { db, store: workspaceStore(db.collection('brandbot_workspace'), () => loadWorkspace(db)) };
    })().catch(error => {
      pending = undefined;
      if (error.name === 'MongoServerSelectionError') {
        throw new WorkspaceError(503, 'Локальна MongoDB зараз недоступна.');
      }
      throw error;
    });
  }
  return { middleware: createWorkspaceApi(connect), close: () => client.close() };
}
