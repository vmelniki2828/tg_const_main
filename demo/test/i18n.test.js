import assert from 'node:assert/strict';
import test from 'node:test';
import { date, number, periods, sources } from '../src/data.js';
import { errorText, eventTitle, getLanguage, messageError, setLanguage, subscribeLanguage, t } from '../src/i18n.js';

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

    setLanguage('unsupported');
    assert.equal(getLanguage(), 'en');
    assert.equal(updates.at(-1), 'en');
  } finally {
    unsubscribe();
    setLanguage(initial);
  }
});
