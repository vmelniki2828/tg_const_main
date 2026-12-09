import { reachableScenario } from './flow-links.js';
import { loyaltyPeriods, periodName } from './loyalty-periods.js';
import { activeScenario, interactiveBlocks } from './campaign-archive.js';

export function voucherPools(bot, config, codes, totals) {
  const activeBot = bot.status === 'active';
  const published = activeBot
    ? totals ? bot.published : reachableScenario(activeScenario(bot.published, bot.archivedCampaigns), bot.handle)
    : [];
  const reachable = new Set(published.map(block => block.id));
  const stock = new Map();
  for (const code of codes) {
    if (code.botId !== bot.id) continue;
    if (!stock.has(code.scope)) stock.set(code.scope, { available: 0, used: 0 });
    stock.get(code.scope)[code.usedBy ? 'used' : 'available']++;
  }
  const blocks = ['quiz', 'trivia'].flatMap(kind =>
    interactiveBlocks(bot, kind).map(block => ({ id: block.id, kind, name: block.title, active: reachable.has(block.id) })));
  const rewards = loyaltyPeriods(config).map(rewardPeriod => ({
    id: rewardPeriod.id, kind: 'loyalty', name: periodName(rewardPeriod), rewardPeriod,
    active: activeBot && Boolean(config?.enabled && rewardPeriod.enabled),
  }));
  const interactiveTotals = new Map(totals?.interactive.map(row => [row.id, row]));
  const loyaltyTotals = new Map(totals?.loyalty.map(row => [row.id, row]));
  return [...blocks, ...rewards].map(pool => {
    const counts = totals ? (pool.kind === 'loyalty' ? loyaltyTotals : interactiveTotals).get(pool.id) : stock.get(pool.id);
    return { available: 0, used: 0, ...counts, ...pool };
  });
}

export function vouchersHref(botId, kind, scope) {
  const params = new URLSearchParams();
  if (kind) params.set('kind', kind);
  if (scope) params.set('scope', scope);
  return '#vouchers/' + botId + (params.size ? '?' + params : '');
}
