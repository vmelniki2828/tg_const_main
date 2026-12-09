import assert from 'node:assert/strict';
import test from 'node:test';
import { date, number, periods, sources } from '../src/data.js';
import { errorText, eventTitle, getLanguage, languages, messageError, setLanguage, subscribeLanguage, t } from '../src/i18n.js';

test('switching the interface language translates labels and formatting while preserving data keys', () => {
  const initial = getLanguage();
  const [period] = periods;
  const [source] = sources;
  const error = messageError('Місце {place} вказано у кількох призах.', { place: 2 });
  const updates = [];
  const unsubscribe = subscribeLanguage(() => updates.push(getLanguage()));
  try {
    setLanguage('uk');
    assert.equal(t(period), '1 хвилина');
    assert.equal(t(source), 'Прямий перехід');
    assert.equal(errorText(error), 'Місце 2 вказано у кількох призах.');

    setLanguage('en');
    assert.equal(t(period), '1 minute');
    assert.equal(t(source), 'Direct');
    assert.equal(periods[0], period);
    assert.equal(sources[0], source);
    assert.equal(t('Блоків у списку — {shown} з {total}', { shown: 2, total: 4 }), 'Blocks shown — 2 of 4');
    assert.equal(errorText(error), 'Place 2 appears in more than one prize.');
    assert.equal(eventTitle('Створено бота · Бот «Тест»'), 'Created bot · Бот «Тест»');
    assert.equal(date('2026-05-13T12:00:00Z'), 'May 13');
    assert.equal(number(1234), '1,234');

    setLanguage('ru');
    assert.equal(t(period), '1 минута');
    assert.equal(t('Блоків у списку — {shown} з {total}', { shown: 2, total: 4 }), 'Блоков в списке — 2 из 4');
    assert.equal(errorText(error), 'Место 2 указано в нескольких призах.');
    assert.equal(eventTitle('Створено бота · Бот «Тест»'), 'Создан бот · Бот «Тест»');
    assert.equal(date('2026-05-13T12:00:00Z'), '13 мая');

    setLanguage('unsupported');
    assert.equal(getLanguage(), 'ru');
    assert.equal(updates.at(-1), 'ru');
  } finally {
    unsubscribe();
    setLanguage(initial);
  }
});

test('the Russian catalog covers the same interface messages and parameters as English', () => {
  const english = languages.en.messages;
  const russian = languages.ru.messages;
  assert.deepEqual(Object.keys(russian).sort(), Object.keys(english).sort());
  const parameters = message => [...message.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
  for (const [key, message] of Object.entries(russian)) {
    assert.ok(message.trim(), key);
    assert.deepEqual(parameters(message), parameters(english[key]), key);
  }
});
