const assert = require('node:assert/strict');
const { test } = require('node:test');
const { importGiveawayParticipants, weightedRandomSelect } = require('../giveawayParticipants');

test('giveaway CSV import deduplicates Telegram IDs and fetches profiles together', async () => {
  const rows = await importGiveawayParticipants('id;project;weight\n10;"Project A, East";0\n11;North;3\n11;West;6\n-1;Invalid;1',
    async ids => {
      assert.deepEqual(ids, [10, 11]);
      return [{ userId: 11, firstName: 'Test' }];
    });
  assert.deepEqual(rows, [
    { userId: 10, project: 'Project A, East', weight: 0, username: '', firstName: '', lastName: '' },
    { userId: 11, project: 'West', weight: 6, username: '', firstName: 'Test', lastName: '' },
  ]);
  await assert.rejects(() => importGiveawayParticipants('invalid id;project;weight', () => assert.fail()), RangeError);
});

test('weighted giveaway drawing updates the total without mutating or picking the same candidate twice', () => {
  const entrants = [{ userId: 1, weight: 0 }, { userId: 2, weight: 1 }, { userId: 3, weight: 9 }];
  assert.deepEqual(weightedRandomSelect(entrants, 2, () => 0.5).map(person => person.userId), [3, 2]);
  assert.deepEqual(entrants.map(person => person.userId), [1, 2, 3]);
});
