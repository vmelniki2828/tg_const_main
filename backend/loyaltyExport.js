const { loyaltyPeriods } = require('./loyaltyPeriods');

function csvRow(values) {
  return values.map(value => {
    const text = String(value ?? '');
    const cell = /^[\t\r\n ]*[=+\-@]/.test(text) ? "'" + text : text;
    return '"' + cell.replace(/"/g, '""') + '"';
  }).join(',');
}

function date(value) {
  const time = new Date(value);
  return value && !Number.isNaN(time.getTime()) ? time.toISOString() : '';
}

async function buildLoyaltyCsv({ User, LoyaltyConfig, LoyaltyPromoCode }, botId) {
  const options = { maxTimeMS: 10000 };
  const [users, config, vouchers, counts] = await Promise.all([
    User.find({ botId }).select('userId username firstName lastName subscribedAt firstSubscribedAt isSubscribed')
      .setOptions(options).lean(),
    LoyaltyConfig.findOne({ botId }).setOptions(options).lean(),
    LoyaltyPromoCode.find({ botId, activated: true }).select('activatedBy period code')
      .sort({ activatedAt: 1, _id: 1 }).setOptions(options).lean(),
    LoyaltyPromoCode.aggregate([
      { $match: { botId } },
      { $group: { _id: '$period', total: { $sum: 1 }, used: { $sum: { $cond: [{ $eq: ['$activated', true] }, 1, 0] } } } }
    ]).option(options)
  ]);
  const periods = loyaltyPeriods(config);
  const assigned = new Map();
  for (const voucher of vouchers) {
    const key = JSON.stringify([voucher.activatedBy, voucher.period]);
    if (!assigned.has(key)) assigned.set(key, voucher.code);
  }
  const result = [csvRow(['User ID', 'Username', 'First Name', 'Last Name', 'Subscribed At',
    'First Subscribed At', 'Is Subscribed', ...periods.flatMap(period => [period.id + ' Reward', period.id + ' PromoCode'])])];
  for (const user of users) {
    const rewards = periods.flatMap(period => {
      const code = assigned.get(JSON.stringify([user.userId, period.id]));
      return [code ? 'Да' : 'Нет', code];
    });
    result.push(csvRow([user.userId, user.username, user.firstName, user.lastName, date(user.subscribedAt),
      date(user.firstSubscribedAt), user.isSubscribed ? 'Да' : 'Нет', ...rewards]));
  }
  const byId = new Map(counts.map(count => [count._id, count]));
  result.push('', csvRow(['Period', 'Total Codes', 'Available Codes', 'Used Codes']));
  for (const { id } of periods) {
    const { total, used } = byId.get(id) ?? { total: 0, used: 0 };
    result.push(csvRow([id, total, total - used, used]));
  }
  result.push('', csvRow(['Period', 'Enabled', 'Message', 'Name', 'Amount', 'Unit']));
  for (const period of periods) {
    result.push(csvRow([period.id, period.enabled ? 'Да' : 'Нет', period.message, period.name,
      period.duration.amount, period.duration.unit]));
  }
  return '\ufeff' + result.join('\r\n');
}

module.exports = { buildLoyaltyCsv };
