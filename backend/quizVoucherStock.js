const historyFields = ['activatedBy', 'activatedAt', 'allocationKey'];
const noHistory = Object.fromEntries(historyFields.map(field => [field, null]));
const unusedVoucher = { activated: { $ne: true } };
const availableQuizVoucher = { ...unusedVoucher, ...noHistory };
const protectedQuizVoucher = { ...unusedVoucher, $nor: [noHistory] };

function isProtectedQuizVoucher(row) {
  return row.activated !== true && historyFields.some(field => row[field] != null);
}

const quizVoucherAvailableExpression = {
  $and: [
    { $ne: [{ $ifNull: ['$activated', false] }, true] },
    ...historyFields.map(field => ({ $eq: [{ $ifNull: ['$' + field, null] }, null] })),
  ],
};

module.exports = {
  unusedVoucher, availableQuizVoucher, protectedQuizVoucher, isProtectedQuizVoucher, quizVoucherAvailableExpression,
};
