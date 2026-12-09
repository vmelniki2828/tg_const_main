import english from './locales/en.js';

const preferenceKey = 'brandbot.interface-language';
export const languages = {
  uk: { name: 'Українська', locale: 'uk-UA', messages: {} },
  en: { name: 'English', locale: 'en-US', messages: english },
};

function preferredLanguage() {
  try {
    const saved = globalThis.localStorage?.getItem(preferenceKey);
    if (Object.hasOwn(languages, saved)) return saved;
  } catch { /* The default works when storage is unavailable. */ }
  return 'uk';
}

let language = preferredLanguage();
const listeners = new Set();

export function getLanguage() {
  return language;
}

export function subscribeLanguage(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setLanguage(next) {
  if (next === language || !Object.hasOwn(languages, next)) return;
  language = next;
  try { globalThis.localStorage?.setItem(preferenceKey, next); } catch { /* Use the new language for this session. */ }
  listeners.forEach(listener => listener());
}

export function locale() {
  return languages[language].locale;
}

function interpolate(message, values = {}) {
  return message.replace(/\{(\w+)\}/g, (placeholder, key) => Object.hasOwn(values, key) ? String(values[key]) : placeholder);
}

export function t(message, values) {
  if (typeof message !== 'string' || !message.trim()) return message;
  const key = message.trim();
  const catalog = languages[language].messages;
  const text = Object.hasOwn(catalog, key) ? catalog[key] : key;
  return message.replace(key, () => interpolate(text, values));
}

export function messageError(message, values) {
  return Object.assign(new Error(interpolate(message, values)), { messageKey: message, values });
}

export function errorText(error) {
  return t(error.messageKey || error.message, error.values);
}

export function eventTitle(title) {
  if (typeof title !== 'string') return title;
  const separator = title.indexOf(' · ');
  if (separator < 0) return t(title);
  return t(title.slice(0, separator + 3)) + title.slice(separator + 3);
}
