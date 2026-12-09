import { studioApi } from './studio-api.js';

const path = '/studio/reports/';

export function loadLiveSummary({ start, end }, signal) {
  return studioApi.request(path + 'overview?' + new URLSearchParams({ start, end }), { signal });
}

export function loadBotReport(bot, view, query, signal) {
  return studioApi.request(path + encodeURIComponent(bot) + '/' + view + '?' + new URLSearchParams(query), { signal });
}
