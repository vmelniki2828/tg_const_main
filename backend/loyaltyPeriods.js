const defaultDurations = {
  '1m': { amount: 1, unit: 'minute' },
  '24h': { amount: 24, unit: 'hour' },
  '7d': { amount: 7, unit: 'day' },
  '30d': { amount: 30, unit: 'day' },
  '90d': { amount: 90, unit: 'day' },
  '180d': { amount: 180, unit: 'day' },
  '360d': { amount: 360, unit: 'day' },
};
const units = { minute: 60_000, hour: 3_600_000, day: 86_400_000 };
const customId = /^period-[a-f0-9]{24}$/;

function durationMs(duration) {
  if (!duration || !Object.hasOwn(units, duration.unit) || !Number.isSafeInteger(duration.amount)) return undefined;
  const threshold = duration.amount * units[duration.unit];
  return threshold > 0 && Number.isSafeInteger(threshold) ? threshold : undefined;
}

const PERIODS = Object.fromEntries(Object.entries(defaultDurations).map(([id, duration]) => [id, durationMs(duration)]));
const isBuiltInPeriod = id => Object.hasOwn(defaultDurations, id);
const isCustomPeriod = id => typeof id === 'string' && customId.test(id);
const isLoyaltyPeriod = id => isBuiltInPeriod(id) || isCustomPeriod(id);

function loyaltyPeriods(config) {
  const settings = config?.periodSettings ?? {};
  const entries = settings instanceof Map ? [...settings] : Object.entries(settings);
  const byId = new Map(entries);
  const ids = [...Object.keys(defaultDurations), ...entries.map(([id]) => id).filter(isCustomPeriod)];
  return ids.flatMap(id => {
    const setting = byId.get(id);
    const duration = durationMs(setting?.duration) ? setting.duration : defaultDurations[id];
    const threshold = durationMs(duration);
    if (!threshold) return [];
    const reward = isBuiltInPeriod(id) ? config?.messages?.[id] : setting;
    return [{ id, duration, threshold, name: setting?.name || '', enabled: reward?.enabled === true, message: reward?.message || '' }];
  }).sort((a, b) => a.threshold - b.threshold);
}

module.exports = { PERIODS, durationMs, isBuiltInPeriod, isCustomPeriod, isLoyaltyPeriod, loyaltyPeriods };
