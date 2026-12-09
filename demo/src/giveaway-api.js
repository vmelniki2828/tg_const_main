const pathFor = (botId, giveawayId) => '/giveaways/' + encodeURIComponent(botId) +
  (giveawayId === undefined ? '' : '/' + encodeURIComponent(giveawayId));

const colorDefaults = {
  backgroundColor: '#1a1a2e',
  winnerColor: '#ffd700',
  winnerTextColor: '#000000',
  participantColor: '#ffffff',
  cardColor: '#667eea',
};

export function giveawayColors(values) {
  return Object.fromEntries(Object.entries(colorDefaults).map(([key, fallback]) => [
    key, /^#[\da-f]{6}$/i.test(values?.[key]) ? values[key] : fallback,
  ]));
}

export function giveawayPrizes(prizes = []) {
  return prizes.map(prize => {
    const placeStart = prize.placeStart ?? prize.place ?? 1;
    return {
      ...prize, placeStart, placeEnd: prize.placeEnd ?? placeStart,
      winner: prize.winner?.userId ? prize.winner : null, winners: prize.winners ?? [],
    };
  });
}

export function giveawayAsset(path) {
  if (typeof path !== 'string') return null;
  const segments = path.replaceAll('\\', '/').replace(/^\//, '').split('/');
  if (segments.length !== 3 || segments[0] !== 'uploads' ||
    !['giveaway_backgrounds', 'prize_images'].includes(segments[1]) ||
    !/^[a-z\d_-]+\.(?:png|jpe?g|webp|gif)$/i.test(segments[2])) return null;
  return {
    filename: segments[2], name: segments[2], kind: 'image',
    url: '/' + segments.map(encodeURIComponent).join('/'),
  };
}

export function participantName(person) {
  return [person.firstName, person.lastName].filter(Boolean).join(' ') ||
    (person.username ? '@' + person.username : String(person.userId));
}

export function giveawayVideo(giveaway) {
  const colors = giveawayColors(giveaway.colorPalette);
  return {
    name: giveaway.name, background: giveawayAsset(giveaway.backgroundImage),
    color: colors.backgroundColor, textColor: colors.participantColor, winnerColor: colors.winnerColor,
    winners: giveawayPrizes(giveaway.prizes).flatMap(prize => {
      const winners = prize.placeStart === prize.placeEnd ? [prize.winner] : prize.winners;
      return winners.flatMap((person, index) => person?.userId ? [{
        id: String(person.userId), name: participantName(person), handle: person.username,
        place: Number(prize.placeStart) + index, prize: prize.name, media: giveawayAsset(prize.prizeImage),
      }] : []);
    }),
  };
}

const serverMessages = {
  'Giveaway not found': 'Розіграш не знайдено.',
  'No valid giveaway participants': 'У CSV немає дійсних учасників.',
  'Too many giveaway participants': 'Список учасників завеликий.',
  'Giveaway publication is already in progress': 'Розіграш уже публікується.',
  'Giveaway is already published': 'Розіграш уже опубліковано.',
  'Invalid giveaway channels': 'Вкажіть @ім’я або ID каналу через кому.',
  'No winners selected. Please select winners first.': 'Для відео й публікації вкажіть назву та заповніть усі призові місця.',
};

export function createGiveawayApi(sendRequest) {
  async function request(path, options) {
    try { return await sendRequest(path, options); }
    catch (error) {
      if (error.name === 'AbortError') throw error;
      const message = serverMessages[error.message] ?? 'Не вдалося оновити розіграш.';
      throw Object.assign(new Error(message), { status: error.status });
    }
  }
  async function upload(botId, id, suffix, field, file) {
    const body = new FormData();
    body.append(field, file);
    return (await request(pathFor(botId, id) + suffix, { method: 'POST', body })).giveaway;
  }

  return {
    list: async (botId, signal) => (await request(pathFor(botId) + '?summary=1', { signal })).giveaways,
    load: async (botId, id, signal) => (await request(pathFor(botId, id), { signal })).giveaway,
    create: async (botId, json) => (await request(pathFor(botId), { method: 'POST', json })).giveaway,
    save: async (botId, id, json) => (await request(pathFor(botId, id), { method: 'PUT', json })).giveaway,
    remove: (botId, id) => request(pathFor(botId, id), { method: 'DELETE' }),
    importParticipants: (botId, id, file) => upload(botId, id, '/upload', 'file', file),
    addAudience: async (botId, id) =>
      (await request(pathFor(botId, id) + '/participants/audience', { method: 'POST' })).giveaway,
    updateParticipant: async (botId, id, userId, json) =>
      (await request(pathFor(botId, id) + '/participants/' + encodeURIComponent(userId), { method: 'PATCH', json })).giveaway,
    uploadBackground: (botId, id, file) => upload(botId, id, '/upload-background', 'backgroundImage', file),
    uploadPrize: (botId, id, index, file) => upload(botId, id, '/prize/' + index + '/upload-image', 'prizeImage', file),
    async draw(botId, id, prizes) {
      return (await request(pathFor(botId, id) + '/random-winners', { method: 'POST', json: { prizes } })).prizes;
    },
    publish(botId, id, { description, selectedChannels }) {
      return request(pathFor(botId, id) + '/publish', {
        method: 'POST', json: { description, selectedChannels }, timeout: 295000,
      });
    },
  };
}
