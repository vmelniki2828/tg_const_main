import assert from 'node:assert/strict';
import test from 'node:test';
import { snapshotSummary } from '../server/snapshot-summary.js';
import { mergeSnapshotDaily, reportActivity } from '../src/reports.js';

test('summary reuses saved daily totals and deduplicates the active audience over the period', async () => {
  const day = '2026-12-09';
  const tables = {
    dailyactivitystats: [{ _id: day, active: 80, starts: 58, clicks: 100 }],
    dailyuseractivities: [{ total: 90 }],
    quizstats: [{ _id: day, count: 12 }],
    triviastats: [{ _id: day, count: 2 }],
    promocodes: [{ _id: day, count: 4 }],
    loyaltypromocodes: [{ _id: day, count: 8 }],
  };
  const db = { collection: name => ({ aggregate(pipeline) {
    const { $match } = pipeline[0];
    assert.equal($match.botId, 'bot-1');
    const bounds = $match.date || $match.completedAt || $match.activatedAt;
    assert.equal(bounds.$gte.toISOString(), '2026-12-08T00:00:00.000Z');
    assert.equal(bounds.$lt.toISOString(), '2026-12-10T00:00:00.000Z');
    return { toArray: async () => tables[name] };
  } }) };
  const result = await snapshotSummary(db, new URLSearchParams({ bot: 'bot-1', start: '2026-12-08', end: day }));
  assert.equal(result.active, 90);
  assert.equal(result.attempts, 14);
  assert.equal(result.vouchers, 12);
  assert.deepEqual(mergeSnapshotDaily(result, {
    daily: [{ when: day, joined: 1, active: 1, starts: 1, clicks: 2, quizzes: 0, vouchers: 0 }],
  }), [{ when: day, joined: 1, active: 81, starts: 59, clicks: 102, quizzes: 14, vouchers: 12 }]);
  assert.equal(result.daily[0].active, 80);
});

test('summary rejects invalid calendar dates without making database queries', async () => {
  await assert.rejects(snapshotSummary(null, new URLSearchParams({
    start: '2026-02-30', end: '2026-03-05',
  })), { status: 400 });
});

test('shared block, button and session IDs stay separate across imported bots', () => {
  const state = { people: [], bots: [], activity: [], codes: [], attempts: [] };
  for (const id of ['one', 'two']) {
    state.bots.push({ id, blocks: [{ id: 'start', title: id, buttons: [{ id: 'next', label: id }] }] });
    state.people.push({ id: '42', botId: id, source: id, joined: '2026-12-09T08:00:00Z' });
    state.activity.push({ botId: id, personId: '42', sessionId: 'legacy', type: 'start', blockId: 'start', when: '2026-12-09T08:00:00Z' },
      { botId: id, personId: '42', sessionId: 'legacy', type: 'click', blockId: 'start', buttonId: 'next', when: '2026-12-09T08:00:10Z' });
  }
  const report = reportActivity(state);
  assert.deepEqual(report.blocks.map(row => [row.title, row.count]), [['one', 1], ['two', 1]]);
  assert.deepEqual(report.buttons.map(row => [row.title, row.count]), [['one', 1], ['two', 1]]);
  assert.deepEqual(report.sources.map(row => row.seconds), [10, 10]);
});
