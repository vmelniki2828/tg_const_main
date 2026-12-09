const MAX_PARTICIPANTS = 25000;

async function importGiveawayParticipants(csv, findUsers) {
  const { importCsv } = await import('../demo/src/data.js');
  const entries = new Map();
  for (const [id, project, rawWeight] of importCsv(csv)) {
    if (!/^\d+$/.test(id)) continue;
    const userId = Number(id);
    const weight = rawWeight ? Number(rawWeight) : 1;
    if (!Number.isSafeInteger(userId) || userId <= 0 || !Number.isFinite(weight) || weight < 0) continue;
    entries.set(userId, { userId, project: (project || '').slice(0, 200), weight: Math.min(weight, Number.MAX_SAFE_INTEGER) });
    if (entries.size > MAX_PARTICIPANTS) throw new RangeError('Too many giveaway participants');
  }
  if (!entries.size) throw new RangeError('No valid giveaway participants');
  const users = await findUsers([...entries.keys()]);
  const profiles = new Map(users.map(user => [user.userId, user]));
  return [...entries.values()].map(entry => {
    const { username = '', firstName = '', lastName = '' } = profiles.get(entry.userId) ?? {};
    return { ...entry, username, firstName, lastName };
  });
}

function weightedRandomSelect(items, count, random = Math.random) {
  if (items.length === 0 || count === 0) return [];
  if (count >= items.length) return [...items];
  const weightOf = item => Math.max(0, item.weight ?? 1);
  const selected = [];
  const available = [...items];
  let totalWeight = available.reduce((sum, item) => sum + weightOf(item), 0);
  for (let index = 0; index < count; index++) {
    let ticket = random() * totalWeight;
    const winningIndex = totalWeight > 0
      ? available.findIndex(item => (ticket -= weightOf(item)) < 0)
      : Math.floor(random() * available.length);
    const [winner] = available.splice(winningIndex === -1 ? available.length - 1 : winningIndex, 1);
    selected.push(winner);
    totalWeight = Math.max(0, totalWeight - weightOf(winner));
  }
  return selected;
}

function removeUnavailableWinners(giveaway) {
  const eligible = new Set(giveaway.participants.map(person => person.userId));
  for (const prize of giveaway.prizes) {
    if (prize.winner?.userId && !eligible.has(prize.winner.userId)) prize.winner = null;
    prize.winners = prize.winners.filter(winner => eligible.has(winner.userId));
  }
}

module.exports = { importGiveawayParticipants, weightedRandomSelect, removeUnavailableWinners, MAX_PARTICIPANTS };
