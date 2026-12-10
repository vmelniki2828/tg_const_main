import { locale, messageError, t } from './i18n.js';

export const durationUnits = { minute: 60000, hour: 3600000, day: 86400000 };
const defaults = {
  '1 хвилина': { amount: 1, unit: 'minute' },
  '24 години': { amount: 24, unit: 'hour' },
  '7 днів': { amount: 7, unit: 'day' },
  '30 днів': { amount: 30, unit: 'day' },
  '90 днів': { amount: 90, unit: 'day' },
  '180 днів': { amount: 180, unit: 'day' },
  '360 днів': { amount: 360, unit: 'day' },
};
export const periods = Object.keys(defaults);

function durationMs({ amount, unit } = {}) {
  const ms = Object.hasOwn(durationUnits, unit) ? amount * durationUnits[unit] : NaN;
  return Number.isSafeInteger(amount) && amount > 0 && Number.isSafeInteger(ms) ? ms : undefined;
}

export function loyaltyPeriods(config) {
  return Object.entries(config?.rewards || {}).flatMap(([id, reward]) => {
    const duration = reward.duration ?? defaults[id];
    const threshold = durationMs(duration);
    return threshold ? [{ ...reward, id, duration, threshold }] : [];
  });
}

export function periodName(period, language) {
  return period.name || formatPeriodDuration(period.duration, language);
}

export function formatPeriodDuration({ amount, unit }, language = locale()) {
  return new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'long' }).format(amount);
}

export function saveLoyaltyPeriod(config, id, { name, amount, unit, enabled, message }) {
  const duration = { amount, unit };
  if (!durationMs(duration)) throw messageError('Вкажіть додатну цілу тривалість періоду.');
  return { ...config, rewards: { ...config.rewards, [id]: {
    name: name.trim(), duration, enabled, message,
  } } };
}
