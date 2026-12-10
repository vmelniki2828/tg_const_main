const express = require('express');
const { lstat } = require('node:fs/promises');
const path = require('node:path');
const { metadata, studioBot, readDraft, toEditorState, storedVersions, studioError, preserveLegacyDirectLinks } = require('./studioScenario');

const botFields = 'id name username botUsername handle isActive createdAt updatedAt editorState studioDraft studioRevision studioVersions';

function studioRevision(doc) {
  return doc.studioRevision ?? 0;
}

function revisionFilter(doc, revision) {
  return {
    _id: doc._id,
    ...(revision === 0 ? { $or: [{ studioRevision: 0 }, { studioRevision: { $exists: false } }] } : { studioRevision: revision }),
  };
}

function conflict() {
  return studioError(409, 'Чернетку змінили в іншому сеансі. Оновіть конструктор.');
}

async function verifyPublishedMedia(blocks, uploadsDir) {
  if (!uploadsDir) return;
  for (const block of blocks) {
    const assets = [...block.assets, ...block.questions.flatMap(question => question.assets)];
    for (const asset of assets) {
      if (!asset.filename || !await lstat(path.join(uploadsDir, asset.filename)).then(file => file.isFile(), () => false)) {
        throw studioError(422, 'Вкладення недоступне. Завантажте його ще раз або приберіть перед публікацією.', block.id);
      }
    }
  }
}

function createStudioRouter({ Bot, reloadBot, uploadsDir, referrals }) {
  const router = express.Router();
  const reloads = new Map();

  function route(handler) {
    return (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
  }

  async function find(id) {
    const doc = await Bot.findOne({ id }).select(botFields).lean();
    if (!doc) throw studioError(404, 'Бота не знайдено.');
    return doc;
  }

  async function findForWrite(req) {
    const revision = req.body?.revision;
    if (!Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER) {
      throw studioError(400, 'Потрібна поточна ревізія чернетки.');
    }
    const doc = await find(req.params.id);
    if (studioRevision(doc) !== revision) throw conflict();
    return { doc, revision };
  }

  async function update(doc, revision, fields) {
    const result = await Bot.findOneAndUpdate(revisionFilter(doc, revision), {
      $set: { ...fields, studioRevision: revision + 1 },
    }, { new: true }).select(botFields).lean();
    if (!result) throw conflict();
    return result;
  }

  async function response(doc) {
    return { bot: await studioBot(doc), revision: studioRevision(doc) };
  }

  function queueReload(botId) {
    const ready = reloads.get(botId) ?? Promise.resolve();
    const next = ready.then(() => reloadBot(botId)).catch(error => {
      // The existing process monitor retries active bots after failed starts.
      console.error('Studio reload failed:', error.name);
    });
    reloads.set(botId, next);
    void next.then(() => {
      if (reloads.get(botId) === next) reloads.delete(botId);
    });
  }

  router.get('/referrals/channels', route(async (req, res) => {
    const approver = await referrals?.getApprover();
    res.json({ configured: Boolean(approver?.configured), channels: approver?.configured ? approver.channels : [] });
  }));

  router.post('/referrals/search', route(async (req, res) => {
    const approver = await referrals?.getApprover();
    if (!approver?.configured) throw studioError(409, 'Підключення до ApproverBot ще не налаштовано.');
    const { chatId, q = '', cursor } = req.body ?? {};
    res.json(await approver.search(chatId, q, cursor));
  }));

  router.get('/referrals/reference', route(async (req, res) => {
    if (!referrals) throw studioError(409, 'Підключення до ApproverBot ще не налаштовано.');
    res.json(await referrals.reference({ chatId: req.query.chatId, linkId: req.query.linkId }));
  }));

  router.get('/bots', route(async (req, res) => {
    const docs = await Bot.aggregate([
      { $sort: { _id: 1 } },
      { $project: { id: 1, name: 1, username: 1, botUsername: 1, handle: 1, isActive: 1, updatedAt: 1,
        hasPublished: { $cond: [{ $isArray: '$editorState.blocks' }, { $gt: [{ $size: '$editorState.blocks' }, 0] }, false] } } },
    ]);
    res.json({ bots: docs.map(metadata) });
  }));

  router.get('/bots/:id', route(async (req, res) => res.json(await response(await find(req.params.id)))));

  router.put('/bots/:id/draft', route(async (req, res) => {
    const { doc, revision } = await findForWrite(req);
    const saved = await update(doc, revision, { studioDraft: readDraft(req.body) });
    res.json(await response(saved));
  }));

  router.post('/bots/:id/publish', route(async (req, res) => {
    const { doc, revision } = await findForWrite(req);
    const bot = await studioBot(doc);
    const { publishScenario } = await import('../demo/src/domain.js');
    let plan;
    try { plan = publishScenario(bot, Date.now()); }
    catch (error) { throw studioError(422, error.message, error.blockId); }
    await verifyPublishedMedia(plan.published, uploadsDir);
    const { published, legacyDirectIds } = preserveLegacyDirectLinks(bot, plan.published, !doc.editorState?.studio);
    const referralRoutes = referrals ? await referrals.prepare(doc.id, published, doc.editorState?.studio?.referralRoutes) : [];
    const versions = [...plan.versions.slice(0, -1), { ...plan.versions.at(-1), blocks: published }];
    const editorState = toEditorState(published, doc.editorState, plan.revision, legacyDirectIds);
    if (referralRoutes.length) editorState.studio.referralRoutes = referralRoutes;
    const saved = await update(doc, revision, {
      editorState,
      studioDraft: { blocks: bot.blocks, archivedCampaigns: bot.archivedCampaigns },
      studioVersions: storedVersions(versions),
      updatedAt: new Date(),
    });
    const restartPending = Boolean(saved.isActive && reloadBot);
    if (restartPending) queueReload(saved.id);
    res.json({ ...await response(saved), restartPending });
  }));

  router.use((error, req, res, next) => {
    if (error.status && error.status < 500) return res.status(error.status).json({ error: error.message, blockId: error.blockId });
    console.error('Studio API failed:', error.name);
    res.status(503).json({ error: 'Сервіс конструктора тимчасово недоступний.' });
  });
  return router;
}

module.exports = { createStudioRouter };
