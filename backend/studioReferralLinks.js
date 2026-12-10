const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { studioError, referralIdPattern } = require('./studioScenario');

const refreshMs = 10 * 60 * 1000;
const maxStaleMs = 24 * 60 * 60 * 1000;
const referenceKey = ({ chatId, linkId }) => chatId + ':' + linkId;
const routeIdentity = route => JSON.stringify([route.blockId, route.buttonId, route.chatId, route.linkId]);

function createStudioReferralLinks({ Bot, database, getApprover, now = Date.now,
  publicUrl = process.env.BRANDBOT_PUBLIC_URL || 'https://brandbot.titanteam.org' }) {
  const origin = new URL(publicUrl);
  const local = origin.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname);
  if ((!local && origin.protocol !== 'https:') || origin.username || origin.password || origin.href !== origin.origin + '/') {
    throw new Error('BRANDBOT_PUBLIC_URL must be an HTTPS origin');
  }
  const urls = () => database().collection('studioReferralUrls');
  const module = import('../demo/src/referral-url.js');
  const requests = new WeakMap();

  async function fetchReference(binding, approver) {
    if (!requests.has(approver)) requests.set(approver, new Map());
    const inFlight = requests.get(approver);
    const id = referenceKey(binding);
    if (inFlight.has(id)) return inFlight.get(id);
    const pending = (async () => {
      let item;
      try {
        item = await approver.get(binding.chatId, binding.linkId);
      } catch (error) {
        if (![403, 404].includes(error.status)) throw error;
        await urls().updateOne({ _id: id }, { $set: { url: '', checkedAt: new Date(now()) } }, { upsert: true });
        throw error;
      }
      const { referralBase } = await module;
      const saved = { name: item.name, url: referralBase(item.url), checkedAt: new Date(now()) };
      await urls().updateOne({ _id: id }, { $set: saved }, { upsert: true });
      return saved;
    })();
    inFlight.set(id, pending);
    try { return await pending; }
    finally { inFlight.delete(id); }
  }

  async function reference(binding, approver = undefined) {
    approver ??= await getApprover();
    if (!approver) throw studioError(409, 'Підключення до ApproverBot ще не налаштовано.');
    if (!approver.allows(binding.chatId)) throw studioError(403, 'Цей канал ApproverBot недоступний.');
    if (typeof binding.linkId !== 'string' || !referralIdPattern.test(binding.linkId)) {
      throw studioError(400, 'Некоректний ID посилання.');
    }
    const cached = await urls().findOne({ _id: referenceKey(binding) });
    let item;
    if (cached && now() - cached.checkedAt.getTime() < refreshMs) item = cached;
    else {
      try { item = await fetchReference(binding, approver); }
      catch (error) {
        if (!cached?.url || now() - cached.checkedAt.getTime() >= maxStaleMs || [403, 404].includes(error.status)) throw error;
        item = cached;
      }
    }
    if (!item?.url) throw studioError(422, 'У ApproverBot немає чинної адреси для цього посилання.');
    return { url: item.url, name: item.name };
  }

  async function prepare(botId, blocks, previous = []) {
    const { buildReferralUrl } = await module;
    const old = new Map(previous.map(route => [routeIdentity(route), route.key]));
    const references = new Map();
    const routes = [], used = new Set();
    let approver;
    for (const block of blocks) {
      for (const button of block.buttons) {
        if (!button.referral || button.action !== 'url') continue;
        const { chatId, linkId, parameters, replace } = button.referral;
        const route = { blockId: block.id, buttonId: button.id, chatId, linkId, parameters, replace };
        const ref = referenceKey(route);
        let selected;
        try {
          if (!references.has(ref)) {
            approver ??= await getApprover();
            if (!approver) throw studioError(409, 'Підключення до ApproverBot ще не налаштовано.');
            references.set(ref, await reference(route, approver));
          }
          selected = references.get(ref);
        } catch (error) {
          throw studioError(error.status || 503, error.status ? error.message : 'Не вдалося перевірити посилання ApproverBot.', block.id);
        }
        if (!buildReferralUrl(selected.url, parameters, replace)) {
          throw studioError(422, 'Перевірте параметри реферального посилання.', block.id);
        }
        const identity = routeIdentity(route);
        if (used.has(identity)) throw studioError(422, 'Кнопки в блоці мають однаковий ID.', block.id);
        used.add(identity);
        const key = old.get(identity) ?? randomUUID().replaceAll('-', '');
        routes.push({ ...route, key });
        button.url = selected.url;
        button.referral = { ...button.referral, name: selected.name,
          redirectUrl: origin.origin + '/api/referrals/r/' + encodeURIComponent(botId) + '/' + key };
      }
    }
    return routes;
  }

  async function redirect(req, res) {
    res.set('Cache-Control', 'no-store');
    const { botId, key } = req.params;
    if (!/^[a-z0-9_.-]{1,128}$/i.test(botId) || !/^[a-f0-9]{32}$/.test(key)) return res.sendStatus(404);
    try {
      const doc = await Bot.findOne({ id: botId, isActive: true, 'editorState.studio.referralRoutes.key': key })
        .select('editorState.studio.referralRoutes').lean();
      const route = doc?.editorState?.studio?.referralRoutes?.find(item => item.key === key);
      if (!route) return res.sendStatus(404);
      const cached = await urls().findOne({ _id: referenceKey(route) });
      if (!cached?.url || now() - cached.checkedAt.getTime() >= maxStaleMs) return res.sendStatus(503);
      const { buildReferralUrl } = await module;
      const destination = buildReferralUrl(cached.url, route.parameters, route.replace);
      return destination ? res.redirect(302, destination) : res.sendStatus(503);
    } catch {
      return res.sendStatus(503);
    }
  }

  async function sync(approver, signal) {
    const bots = Bot.find({ isActive: true, 'editorState.studio.referralRoutes.0': { $exists: true } })
      .select('editorState.studio.referralRoutes').lean().cursor();
    const visited = new Set();
    for await (const bot of bots) {
      for (const route of bot.editorState.studio.referralRoutes) {
        if (signal.aborted) return;
        const key = referenceKey(route);
        if (visited.has(key) || !approver.allows(route.chatId)) continue;
        visited.add(key);
        const cached = await urls().findOne({ _id: key }, { projection: { checkedAt: 1 } });
        if (cached && now() - cached.checkedAt.getTime() < refreshMs) continue;
        if (signal.aborted || await getApprover() !== approver) return;
        try { await fetchReference(route, approver); } catch (error) {
          if (signal.aborted) return;
          if (error.status === 429) {
            await delay(60_000, undefined, { signal });
            if (await getApprover() !== approver) return;
            try { await fetchReference(route, approver); } catch (retry) {
              if (retry.status === 429) return;
              if (![403, 404].includes(retry.status)) console.warn('Studio referral refresh failed:', retry.name);
            }
          } else if (![403, 404].includes(error.status)) console.warn('Studio referral refresh failed:', error.name);
        }
        await delay(3000, undefined, { signal });
      }
    }
  }

  function start() {
    const controller = new AbortController();
    let timer;
    const run = async () => {
      const began = now();
      try {
        const approver = await getApprover();
        if (!approver || controller.signal.aborted) return;
        await sync(approver, controller.signal);
      }
      catch (error) { if (!controller.signal.aborted) console.warn('Studio referral sync failed:', error.name); }
      if (!controller.signal.aborted) timer = setTimeout(run, Math.max(1000, refreshMs - (now() - began))).unref();
    };
    timer = setTimeout(run, 0).unref();
    return () => { controller.abort(); clearTimeout(timer); };
  }

  return { getApprover, prepare, redirect, reference, start };
}

module.exports = { createStudioReferralLinks };
