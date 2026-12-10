import { studioApi } from './studio-api.js';

const botPath = id => '/studio/vouchers/' + encodeURIComponent(id);
const poolPath = (id, kind, scope) => [botPath(id), encodeURIComponent(kind), encodeURIComponent(scope)].join('/');

export const voucherApi = {
  overview: (id, signal) => studioApi.request(botPath(id), { signal }),
  list: (id, kind, scope, filters, signal) =>
    studioApi.request(poolPath(id, kind, scope) + '?' + new URLSearchParams(filters), { signal }),
  exportHref: (id, kind, scope) => '/api' + poolPath(id, kind, scope) + '/export',
  add: (id, kind, scope, codes, moveUnused) =>
    studioApi.request(poolPath(id, kind, scope), { method: 'POST', json: { codes, moveUnused }, timeout: 120000 }),
  remove: (id, kind, scope) =>
    studioApi.request(poolPath(id, kind, scope), { method: 'DELETE' }),
};
