const { escapeTelegramHtml, formatLegacyMessage } = require('./telegramScenario');

const unitFormat = Object.fromEntries(['day', 'hour', 'minute'].map(unit =>
  [unit, new Intl.NumberFormat('ru-RU', { style: 'unit', unit, unitDisplay: 'long' })]));
const dateFormat = new Intl.DateTimeFormat('ru-RU');

function formatDuration(minutes) {
  const parts = [
    ['day', Math.floor(minutes / 1440)],
    ['hour', Math.floor((minutes % 1440) / 60)],
    ['minute', minutes % 60],
  ];
  return parts.filter(([, amount]) => amount > 0).map(([unit, amount]) => unitFormat[unit].format(amount)).join(', ')
    || unitFormat.minute.format(0);
}

function periodLabel(period) {
  return period.name || unitFormat[period.duration.unit].format(period.duration.amount);
}

function rewardText(message) {
  if (typeof message !== 'string') return '';
  const text = message.trim();
  const unwrapped = text.includes('\n') && text.startsWith('"') && text.endsWith('"')
    ? text.slice(1, -1)
    : text.replace(/^"\s*\r?\n|\r?\n\s*"$/g, '');
  return formatLegacyMessage(unwrapped.trim());
}

function formatLoyaltyMessage({ elapsed, isSubscribed, periods, vouchers }) {
  const status = isSubscribed ? '🟢 Подписан' : '🔴 Отписан (время на паузе)';
  const sections = [
    '<b>🎁 Система лояльности</b>',
    `📅 Вы с нами: <b>${formatDuration(Math.floor(elapsed / 60_000))}</b>\nСтатус: ${status}`,
  ];

  const awarded = new Set(vouchers.map(voucher => voucher.period));
  const enabled = periods.filter(period => period.enabled);
  const next = enabled.find(period => !awarded.has(period.id));
  if (!enabled.length) sections.push('❌ Программа лояльности не настроена');
  else if (!next) sections.push('🎉 Вы получили все доступные награды!');
  else {
    const remaining = Math.ceil((next.threshold - elapsed) / 60_000);
    const label = escapeTelegramHtml(periodLabel(next));
    sections.push(`⏳ <b>Следующий бонус · ${label}</b>\n` +
      (remaining > 0 ? `Осталось: ${formatDuration(remaining)}` : 'Бонус уже доступен!'));
  }

  if (!vouchers.length) sections.push('📭 Пока у вас нет полученных промокодов');
  else {
    const byId = new Map(periods.map(period => [period.id, period]));
    const issued = vouchers.map(voucher => {
      const period = byId.get(voucher.period);
      const label = escapeTelegramHtml(period ? periodLabel(period) : voucher.period);
      const timestamp = voucher.activatedAt ? new Date(voucher.activatedAt).getTime() : NaN;
      const received = Number.isFinite(timestamp) ? ' · ' + dateFormat.format(timestamp) : '';
      return [`<b>${label}</b>${received}`, rewardText(period?.message),
        `🎫 Промокод: <code>${escapeTelegramHtml(voucher.code)}</code>`].filter(Boolean).join('\n');
    });
    sections.push('<b>🎫 Полученные промокоды</b>', ...issued);
  }

  return sections.join('\n\n');
}

function loyaltyNavigation({ keyboard = [], inlineKeyboard = [], replyOptions } = {}, keepReply = false) {
  const reply = keepReply ? [] : keyboard;
  return { keyboard: reply, inlineKeyboard: reply.length ? [] : inlineKeyboard,
    replyOptions: { ...replyOptions, force_reply: false } };
}

module.exports = { formatLoyaltyMessage, loyaltyNavigation };
