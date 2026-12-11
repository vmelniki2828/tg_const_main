const express = require('express');
const { Types } = require('mongoose');
const { loyaltyPeriods } = require('./loyaltyPeriods');
const { findInteractiveBlock } = require('./studioResults');
const {
  unusedVoucher, availableQuizVoucher, protectedQuizVoucher, isProtectedQuizVoucher, quizVoucherAvailableExpression,
} = require('./quizVoucherStock');

const PAGE_SIZE = 50;
const MAX_QUERY_MS = 5000;
const MAX_BATCH = 20000;
const idPattern = /^[a-z\d_.-]{1,128}$/i;

function requestError(status, message) {
  return Object.assign(new Error(message), { status });
}

function codeList(raw) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_BATCH ||
      raw.some(code => typeof code !== 'string' || !code.trim() || code.length > 256 || /[\r\n\u0000]/.test(code))) {
    throw requestError(400, 'Перевірте список кодів. За раз можна додати до 20 000 кодів.');
  }
  return [...new Set(raw.map(code => code.trim()))];
}

function createAdminVoucherRouter({ Bot, LoyaltyConfig, LoyaltyPromoCode, PromoCode }) {
  const router = express.Router();
  const route = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

  async function findBot(botId) {
    const bot = idPattern.test(botId) && await Bot.findOne({ id: botId })
      .select('editorState.blocks.id editorState.blocks.type studioDraft.blocks.id studioDraft.blocks.type studioDraft.archivedCampaigns').maxTimeMS(MAX_QUERY_MS).lean();
    if (!bot) throw requestError(404, 'Бота не знайдено.');
    return bot;
  }

  function stock(Model, botId, scopeField) {
    return Model.aggregate([
      { $match: { botId } },
      { $group: { _id: '$' + scopeField, total: { $sum: 1 },
        available: { $sum: { $cond: [Model === PromoCode ? quizVoucherAvailableExpression :
          { $ne: [{ $ifNull: ['$activated', false] }, true] }, 1, 0] } },
        used: { $sum: { $cond: [{ $eq: ['$activated', true] }, 1, 0] } } } },
    ]).option({ maxTimeMS: MAX_QUERY_MS });
  }

  router.get('/:botId', route(async (req, res) => {
    const { botId } = req.params;
    if (!idPattern.test(botId) || !await Bot.exists({ id: botId }).maxTimeMS(MAX_QUERY_MS)) {
      throw requestError(404, 'Бота не знайдено.');
    }
    const [interactive, loyalty, config] = await Promise.all([
      stock(PromoCode, botId, 'quizId'), stock(LoyaltyPromoCode, botId, 'period'),
      LoyaltyConfig.findOne({ botId }).select('isEnabled messages periodSettings').lean().maxTimeMS(MAX_QUERY_MS),
    ]);
    const counts = list => list.filter(item => item._id != null).map(({ _id, total, available, used }) => {
      const protectedCount = total - available - used;
      return { id: String(_id), available, used, ...(protectedCount ? { protected: protectedCount } : {}) };
    });
    res.json({
      interactive: counts(interactive),
      loyalty: counts(loyalty),
      config: { enabled: config?.isEnabled === true,
        rewards: Object.fromEntries(loyaltyPeriods(config).map(({ id, ...period }) => [id, period])) },
    });
  }));

  async function pool(req) {
    const { botId, kind, scope } = req.params;
    if (!idPattern.test(scope) || !['quiz', 'trivia', 'loyalty'].includes(kind)) {
      throw requestError(400, 'Некоректний запас ваучерів.');
    }
    const bot = await findBot(botId);
    if (kind === 'loyalty') {
      const config = await LoyaltyConfig.findOne({ botId }).select('messages periodSettings').lean().maxTimeMS(MAX_QUERY_MS);
      if (loyaltyPeriods(config).some(item => item.id === scope)) {
        return { Model: LoyaltyPromoCode, filter: { botId, period: scope }, availableFilter: unusedVoucher };
      }
    } else {
      const record = findInteractiveBlock(bot, scope);
      if (record?.type === kind) return { Model: PromoCode, filter: { botId, quizId: scope }, availableFilter: availableQuizVoucher };
    }
    throw requestError(404, 'Запас ваучерів не знайдено.');
  }

  const poolRoute = '/:botId/:kind/:scope';
  router.get(poolRoute + '/export', route(async (req, res) => {
    const { Model, filter } = await pool(req);
    const WorkbookWriter = require('exceljs').stream.xlsx.WorkbookWriter;
    const cursor = Model.find(filter).select('code activated activatedBy activatedAt allocationKey').sort({ _id: 1 })
      .maxTimeMS(MAX_QUERY_MS).lean().cursor();
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment('brandbot-vouchers.xlsx');
    const workbook = new WorkbookWriter({ stream: res });
    const sheet = workbook.addWorksheet('Vouchers');
    const interactive = Model === PromoCode;
    sheet.addRow(interactive ? ['Code', 'Issued', 'Telegram ID', 'Prior issuance'] : ['Code', 'Issued', 'Telegram ID']).commit();
    try {
      for await (const row of cursor) {
        if (res.destroyed) break;
        const values = [row.code, row.activated === true, row.activatedBy ?? ''];
        if (interactive) values.push(isProtectedQuizVoucher(row));
        sheet.addRow(values).commit();
      }
      if (!res.destroyed) await workbook.commit();
    } finally {
      await cursor.close();
    }
  }));

  router.get(poolRoute, route(async (req, res) => {
    const page = Number(req.query.page ?? 1);
    const { search = '', status = 'all' } = req.query;
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000 || typeof search !== 'string' || search.length > 128 ||
        !['all', 'used', 'available', 'protected'].includes(status)) throw requestError(400, 'Некоректний фільтр ваучерів.');
    const { Model, filter, availableFilter } = await pool(req);
    const interactive = Model === PromoCode;
    if (!interactive && status === 'protected') throw requestError(400, 'Некоректний фільтр ваучерів.');
    const query = { ...filter };
    if (search.trim()) query.code = { $regex: search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const statuses = { used: { activated: true }, available: availableFilter, protected: protectedQuizVoucher };
    if (status !== 'all') Object.assign(query, statuses[status]);
    const [available, used, protectedCount, filteredTotal, rows] = await Promise.all([
      Model.countDocuments({ ...filter, ...availableFilter }).maxTimeMS(MAX_QUERY_MS),
      Model.countDocuments({ ...filter, activated: true }).maxTimeMS(MAX_QUERY_MS),
      interactive ? Model.countDocuments({ ...filter, ...protectedQuizVoucher }).maxTimeMS(MAX_QUERY_MS) : 0,
      search.trim() ? Model.countDocuments(query).maxTimeMS(MAX_QUERY_MS) : null,
      Model.find(query).select('code activated activatedBy activatedAt allocationKey').sort({ _id: 1 })
        .skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).maxTimeMS(MAX_QUERY_MS).lean(),
    ]);
    const totals = { all: available + used + protectedCount, available, used, protected: protectedCount };
    res.json({ available, used, protected: protectedCount, total: filteredTotal ?? totals[status], page, pageSize: PAGE_SIZE, rows: rows.map(row => ({
      id: String(row._id), code: row.code, used: row.activated === true, usedBy: row.activatedBy ?? '',
      protected: interactive && isProtectedQuizVoucher(row),
    })) });
  }));

  router.post(poolRoute, route(async (req, res) => {
    const codes = codeList(req.body?.codes);
    const { Model, filter, availableFilter } = await pool(req);
    const interactive = Model === PromoCode;
    const key = interactive ? {} : filter;
    const codeFilter = { ...key, code: { $in: codes } };
    const transferableFilter = { $nor: [filter], ...availableQuizVoucher };
    let added = 0;
    let moved = 0;
    if (req.body.moveUnused === true) {
      if (!interactive) throw requestError(400, 'Цей запас не підтримує перенесення кодів.');
      moved = (await PromoCode.updateMany({ ...codeFilter, ...transferableFilter },
        { $set: { ...filter, activated: false } })).modifiedCount;
    } else {
      const operations = codes.map(code => ({
        updateOne: { filter: { ...key, code },
          update: { $setOnInsert: { _id: new Types.ObjectId(), ...filter, code, activated: false } }, upsert: true },
      }));
      try {
        added = (await Model.bulkWrite(operations, { ordered: false })).upsertedCount;
      } catch (error) {
        if (!error.writeErrors?.length || error.writeErrors.some(item => item.code !== 11000) ||
            error.result?.getWriteConcernError?.()) throw error;
        added = error.result.upsertedCount;
      }
    }
    const states = {
      issued: { activated: true },
      availableHere: { ...filter, ...availableFilter },
    };
    if (interactive) Object.assign(states, { transferable: transferableFilter, protected: protectedQuizVoucher });
    const [counts] = await Model.aggregate([
      { $match: codeFilter },
      { $facet: Object.fromEntries(Object.entries(states).map(([name, match]) =>
        [name, [{ $match: match }, { $count: 'count' }]])) },
    ]).option({ maxTimeMS: MAX_QUERY_MS });
    const summary = Object.fromEntries(Object.entries(counts).map(([name, rows]) => [name, rows[0]?.count ?? 0]));
    res.json({ added, moved, transferable: 0, protected: 0, ...summary, skipped: codes.length - added - moved });
  }));

  router.delete(poolRoute, route(async (req, res) => {
    const { Model, filter, availableFilter } = await pool(req);
    const result = await Model.deleteMany({ ...filter, ...availableFilter }).maxTimeMS(MAX_QUERY_MS);
    res.json({ deleted: result.deletedCount });
  }));

  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.status && error.status < 500) return res.status(error.status).json({ error: error.message });
    console.error('Admin voucher request failed:', error.name);
    res.status(error.code === 50 ? 504 : 503).json({ error: 'Не вдалося завантажити ваучери.' });
  });
  return router;
}

module.exports = { createAdminVoucherRouter };
