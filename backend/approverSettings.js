const express = require('express');
const { createCipheriv, createDecipheriv, hkdfSync, randomBytes } = require('node:crypto');
const { createApproverReferrals, readChannels } = require('./approverReferrals');
const { referralChannelPattern, studioError } = require('./studioScenario');

const settingsId = 'approver';
const algorithm = 'aes-256-gcm';
const context = 'brandbot:approver-bearer:v1';

function createApproverSettings({ database, secret, createClient = createApproverReferrals,
  defaultChannels = readChannels(process.env.APPROVER_MCP_CHANNELS) }) {
  const encryptionKey = Buffer.from(hkdfSync('sha256', secret, '', context, 32));
  const collection = () => database().collection('integrationSettings');
  const filter = { _id: settingsId };
  const read = () => collection().findOne(filter);
  let cached;
  let generation = 0;

  function seal(key) {
    const iv = randomBytes(12);
    const cipher = createCipheriv(algorithm, encryptionKey, iv);
    const ciphertext = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), ciphertext].map(value => value.toString('base64url')).join('.');
  }

  function unseal(sealed) {
    const [iv, tag, ciphertext] = sealed.split('.').map(value => Buffer.from(value, 'base64url'));
    const decipher = createDecipheriv(algorithm, encryptionKey, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }

  function clear() {
    generation++;
    cached?.client.close();
    cached = undefined;
  }

  function status(doc) {
    return { hasKey: Boolean(doc?.encryptedKey), channelCount: doc?.channels?.length ?? 0,
      channelIds: doc?.channelIds ?? '' };
  }

  async function getClient() {
    const started = generation;
    const doc = await read();
    if (started !== generation) return getClient();
    if (doc?.encryptedKey === cached?.encryptedKey) return cached?.client;
    clear();
    if (!doc?.encryptedKey) return undefined;
    let key;
    try { key = unseal(doc.encryptedKey); }
    catch { throw studioError(503, 'Не вдалося розшифрувати ключ ApproverBot. Збережіть його знову.'); }
    const client = createClient({ key, channels: new Map(doc.channels) });
    cached = { encryptedKey: doc.encryptedKey, client };
    return client;
  }

  async function save(body) {
    const rawKey = body?.key;
    const rawChannels = body?.channelIds ?? '';
    const key = typeof rawKey === 'string' && rawKey.length <= 4103 ? rawKey.trim().replace(/^Bearer[ \t]+/i, '') : '';
    if (!/^[A-Za-z0-9._~+/=-]{1,4096}$/.test(key)) {
      throw studioError(400, 'Вставте чинний Bearer-ключ ApproverBot.');
    }
    const ids = typeof rawChannels === 'string' && rawChannels.length <= 4000
      ? [...new Set(rawChannels.split(/[\s,]+/).filter(Boolean))] : null;
    if (!ids || !ids.every(id => referralChannelPattern.test(id))) {
      throw studioError(400, 'Вкажіть коректні ID каналів ApproverBot.');
    }
    const previous = await read();
    const selected = ids.length ? new Map(ids.map(id => [id, defaultChannels.get(id) ?? id])) : defaultChannels;
    const candidate = createClient({ key, channels: selected });
    let channels;
    try { channels = await candidate.check(); }
    finally { candidate.close(); }
    const doc = { encryptedKey: seal(key), channels: [...channels], channelIds: ids.join('\n') };
    try {
      if (!previous) await collection().insertOne({ ...filter, ...doc });
      else {
        const result = await collection().updateOne({ ...filter, encryptedKey: previous.encryptedKey }, { $set: doc });
        if (!result.matchedCount) throw studioError(409, 'Налаштування ApproverBot змінилися. Оновіть сторінку.');
      }
    } catch (error) {
      if (error.code === 11000) throw studioError(409, 'Налаштування ApproverBot змінилися. Оновіть сторінку.');
      throw error;
    }
    clear();
    return status(doc);
  }

  return {
    getClient,
    async status() { return status(await read()); },
    save,
    async remove() {
      await collection().deleteOne(filter);
      clear();
      return status(null);
    },
  };
}

function createApproverSettingsRouter(settings, changed) {
  const router = express.Router();
  router.use((req, res, next) => {
    if (req.adminAccount?.role !== 'superadmin') return res.status(403).json({ error: 'Доступ обмежено.' });
    next();
  });
  router.use(express.json({ limit: '16kb' }));
  function route(handler) {
    return (req, res, next) => handler(req, res).catch(next);
  }
  router.get('/', route(async (req, res) => res.json(await settings.status())));
  router.post('/', route(async (req, res) => {
    const result = await settings.save(req.body);
    changed();
    res.json(result);
  }));
  router.delete('/', route(async (req, res) => {
    const result = await settings.remove();
    changed();
    res.json(result);
  }));
  router.use((error, req, res, next) => {
    if (error.type === 'entity.parse.failed' || error.status === 413) {
      return res.status(400).json({ error: 'Некоректний запит налаштувань ApproverBot.' });
    }
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('ApproverBot settings failed:', error.name);
    return res.status(503).json({ error: 'Не вдалося зберегти налаштування ApproverBot.' });
  });
  return router;
}

module.exports = { createApproverSettings, createApproverSettingsRouter };
