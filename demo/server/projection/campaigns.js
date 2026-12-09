import { periods } from '../../src/data.js';
import { archiveAsset, count, documentTime, id, list, profile, text, timestamp } from './values.js';

const periodKeys = ['1m', '24h', '7d', '30d', '90d', '180d', '360d'];
export const periodLabels = Object.fromEntries(periodKeys.map((code, index) => [code, periods[index]]));

export function mapLoyalty(row) {
  const channel = row?.channelSettings;
  return {
    enabled: row?.isEnabled === true,
    requires: channel?.isRequired === true,
    channel: text(channel?.channelId || channel?.channelUsername),
    channelTitle: text(channel?.channelTitle),
    missing: text(channel?.notSubscribedMessage) || 'Для участі підпишіться на канал.',
    auto: false,
    nextCheckAt: 0,
    rewards: Object.fromEntries(periodKeys.map(key => [periodLabels[key], {
      enabled: row?.messages?.[key]?.enabled === true,
      message: text(row?.messages?.[key]?.message),
    }])),
  };
}

export function mapCheck(row) {
  const selected = Object.hasOwn(periodLabels, row.period) ? [periodLabels[row.period]] : [];
  return {
    id: id(row._id),
    mode: 'manual',
    // A worker process for a running production check is not part of the snapshot.
    state: row.status === 'completed' ? 'done' : 'cancelled',
    sourceStatus: text(row.status),
    selected,
    queue: [],
    total: count(row.total),
    checked: count(row.checked),
    issued: count(row.issued),
    already: count(row.alreadyIssued),
    empty: count(row.noStock),
    skipped: typeof row.skipped === 'number' ? count(row.skipped)
      : Object.values(row.skipped || {}).reduce((sum, value) => sum + count(value), 0),
    startedAt: documentTime(row, row.createdAt),
    finishedAt: timestamp(row.finishedAt),
  };
}

export function mapVoucher(row, loyalty = false) {
  const voucherId = id(row._id);
  const used = row.activated === true;
  return {
    id: voucherId,
    botId: id(row.botId),
    code: text(row.code),
    scope: loyalty ? Object.hasOwn(periodLabels, row.period) ? periodLabels[row.period] : text(row.period) : id(row.quizId),
    usedBy: used ? id(row.activatedBy) || 'unknown-' + voucherId : '',
    when: used ? timestamp(row.activatedAt) : documentTime(row, row.createdAt),
  };
}

function mapParticipant(row) {
  const participantId = id(row.userId);
  return participantId ? { id: participantId, ...profile(row, participantId),
    project: text(row.project), weight: Math.max(1, count(row.weight)) } : null;
}

function mapPrizes(row) {
  return list(row.prizes).map((item, index) => {
    const from = Number(item.placeStart ?? item.place ?? index + 1);
    return {
      id: id(item._id) || 'prize-' + index, name: text(item.name).trim() || 'Приз ' + from,
      from, to: Number(item.placeEnd ?? item.place ?? from), media: archiveAsset(item.prizeImage, 'image/*'),
    };
  });
}

function mapWinners(rawPrizes, prizes, participants) {
  return prizes.flatMap((prize, index) => {
    const raw = rawPrizes[index];
    const assigned = list(raw.winners);
    const winners = assigned.length ? assigned : raw.winner ? [raw.winner] : [];
    return winners.flatMap((rawWinner, offset) => {
      const winner = rawWinner && mapParticipant(rawWinner);
      const place = prize.from + offset;
      if (!winner || place > prize.to) return [];
      if (!participants.has(winner.id)) participants.set(winner.id, winner);
      return [{ ...participants.get(winner.id), place, prize: prize.name, media: prize.media }];
    });
  });
}

function color(value, fallback) {
  return /^#[\da-f]{6}$/i.test(text(value)) ? value : fallback;
}

export function mapGiveaway(row) {
  const raw = list(row.participants).map(mapParticipant).filter(Boolean);
  const participants = new Map(raw.map(person => [person.id, person]));
  const prizes = mapPrizes(row);
  const winners = mapWinners(list(row.prizes), prizes, participants);
  return {
    id: id(row._id), botId: id(row.botId), name: text(row.name), description: text(row.description),
    status: row.status === 'completed' || row.status === 'published' ? 'published' : 'draft',
    when: documentTime(row, row.createdAt, row.updatedAt),
    channels: list(row.selectedChannels).map(id).filter(Boolean).join(', '),
    participants: [...participants.values()], prizes, winners,
    color: color(row.colorPalette?.backgroundColor, '#3159e8'),
    textColor: color(row.colorPalette?.participantColor, '#ffffff'),
    winnerColor: color(row.colorPalette?.winnerColor, '#a4f5d6'),
    background: archiveAsset(row.backgroundImage, 'image/*'),
  };
}
