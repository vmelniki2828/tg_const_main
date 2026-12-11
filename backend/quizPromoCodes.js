const { PromoCode } = require('./models');
const { availableQuizVoucher } = require('./quizVoucherStock');

async function claimQuizPromoCode(botId, quizId, userId) {
  await PromoCode.init();
  const assigned = { botId, quizId, activated: true, activatedBy: userId };
  const existing = await PromoCode.findOne(assigned).select('code').lean();
  if (existing) return existing.code;

  try {
    const claimed = await PromoCode.findOneAndUpdate(
      { botId, quizId, ...availableQuizVoucher },
      { $set: { activated: true, activatedBy: userId, activatedAt: new Date(),
        allocationKey: JSON.stringify([botId, String(quizId), userId]) } },
      { new: true, sort: { _id: 1 }, projection: { code: 1 } }
    ).lean();
    if (claimed) return claimed.code;
  } catch (error) {
    if (error.code !== 11000) throw error;
    const concurrent = await PromoCode.findOne(assigned).select('code').lean();
    if (!concurrent) throw error;
    return concurrent.code;
  }

  // Another request for this user may have claimed the last available code.
  return (await PromoCode.findOne(assigned).select('code').lean())?.code || '';
}

module.exports = { claimQuizPromoCode };
