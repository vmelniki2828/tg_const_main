import { locale } from './i18n.js';

export function matchesSearch(query, ...values) {
  const normalize = text => text.normalize('NFC').toLocaleLowerCase(locale());
  const term = normalize(query.trim());
  return !term || values.some(value => typeof value === 'string' && normalize(value).includes(term));
}
