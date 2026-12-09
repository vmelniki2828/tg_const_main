import english from './locales/en.js';
import russian from './locales/ru.js';
import { en as adminEnglish, ru as adminRussian } from './locales/live-admin.js';

const preferenceKey = 'brandbot.interface-language';
const cookiePrefix = preferenceKey + '=';
const preferenceMaxAge = 365 * 24 * 60 * 60;

export const languages = {
  uk: { name: 'Українська', locale: 'uk-UA', messages: {} },
  en: { name: 'English', locale: 'en-US', messages: { ...english, ...adminEnglish } },
  ru: { name: 'Русский', locale: 'ru-RU', messages: { ...russian, ...adminRussian } },
};

function languageCookie() {
  const entry = document.cookie.split(';').map(cookie => cookie.trim())
    .find(cookie => cookie.startsWith(cookiePrefix));
  const value = entry?.slice(cookiePrefix.length);
  return Object.hasOwn(languages, value) ? value : undefined;
}

function saveLanguage(next) {
  if (typeof document === 'undefined') return;
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  try {
    document.cookie = cookiePrefix + next + '; Path=/; Max-Age=' + preferenceMaxAge + '; SameSite=Lax' + secure;
    if (languageCookie() === next) globalThis.localStorage?.removeItem(preferenceKey);
  } catch { /* Keep the active language if browser storage is unavailable. */ }
}

function preferredLanguage() {
  if (typeof document === 'undefined') return 'uk';
  try {
    const saved = languageCookie();
    if (saved) return saved;

    // Migrate an explicit choice from the previous localStorage implementation.
    const previous = globalThis.localStorage?.getItem(preferenceKey);
    if (Object.hasOwn(languages, previous)) {
      saveLanguage(previous);
      return previous;
    }
  } catch { /* Browser language settings still work without storage. */ }

  for (const tag of [...(navigator.languages ?? []), navigator.language]) {
    const code = tag?.split('-')[0].toLowerCase();
    if (Object.hasOwn(languages, code)) return code;
  }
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
  if (!Object.hasOwn(languages, next)) return;
  saveLanguage(next);
  if (next === language) return;
  language = next;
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
