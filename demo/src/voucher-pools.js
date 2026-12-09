import { flowLinks } from './flow-links.js';
import { loyaltyPeriods, periodName } from './loyalty-periods.js';

export function interactiveBlocks(bot, type) {
  return [...new Map([...bot.published, ...bot.blocks]
    .filter(block => block.type === type).map(block => [block.id, block])).values()];
}

function reachableFromStart(blocks) {
  const byId = new Map(blocks.map(block => [block.id, block]));
  const start = blocks.find(block => block.type === 'start');
  const visited = new Set(start ? [start.id] : []);
  for (const id of visited) {
    for (const link of flowLinks(byId.get(id))) {
      if (!link.url && link.target !== 'url' && byId.has(link.target)) visited.add(link.target);
    }
  }
  return visited;
}

export function voucherPools(bot, config, codes) {
  const activeBot = bot.status === 'active';
  const reachable = reachableFromStart(activeBot ? bot.published : []);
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
    active: activeBot && Boolean(config.enabled && rewardPeriod.enabled),
  }));
  return [...blocks, ...rewards].map(pool => ({ available: 0, used: 0, ...stock.get(pool.id), ...pool }));
}

export function vouchersHref(botId, kind, scope) {
  const params = new URLSearchParams();
  if (kind) params.set('kind', kind);
  if (scope) params.set('scope', scope);
  return '#vouchers/' + botId + (params.size ? '?' + params : '');
}
