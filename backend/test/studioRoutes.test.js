const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const https = require('node:https');
const { Readable } = require('node:stream');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const session = require('express-session');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const models = require('../models');
const { Bot, User, QuizStats, TriviaStats, PromoCode, DailyUserActivity, LoyaltyPromoCode, UserNavigationPath } = models;
const { AdminAccount } = require('../adminModels');
const { hashPassword } = require('../adminPasswords');
const { createAdminAuth } = require('../adminAuth');
const { createStudioRouter } = require('../studioRoutes');
const { createApproverReferrals } = require('../approverReferrals');
const { lookupWithPublicFallback } = require('../providerDns');
const { createApproverSettings, createApproverSettingsRouter } = require('../approverSettings');
const { createStudioReferralLinks } = require('../studioReferralLinks');
const { createStudioRuntime } = require('../telegramScenario');
const { createStudioResults } = require('../studioResults');
const { createAdminReportRouter } = require('../adminReportRoutes');
const { createOverviewReports } = require('../overviewReports');
const { createAdminVoucherRouter } = require('../adminVoucherRoutes');
const { createStudioPreviews } = require('../studioPreviews');

const origin = 'http://localhost:3000';
const password = 'studio-local-test-password';
const fakeToken = 'local-only-studio-token';
const botPath = '/api/studio/bots/bot';
const approverSettingsPath = '/api/integrations/approver';
const filename = 'media-10000-1.png';
const restarts = [];
let previewsRendered = 0;
let mongo, server, uploadsDir, base;
let referrals, referralUrl, referralNow, approverSettings;
const referralRequests = [];
const approverRequests = [];
const referralChannel = '-100123';
const approverKey = 'local-approver-test-key';
const nextApproverKey = 'local-approver-rotated-key';
const secret = 'studio-test-only-session-secret-long-enough';
const approverOptions = {
  database: () => mongoose.connection.db, secret, defaultChannels: new Map(),
  createClient: options => createApproverReferrals({
    ...options, endpoint: 'https://approver.example.test/mcp/technical/', fetcher: mockApprover,
  }),
};

async function mockApprover(endpoint, request) {
  assert.equal(endpoint.hostname, 'approver.example.test');
  const authorization = request.headers.authorization;
  approverRequests.push(authorization);
  if (authorization === 'Bearer offline-key') throw Object.assign(new Error('getaddrinfo EAI_AGAIN'), { code: 'EAI_AGAIN' });
  if (![approverKey, nextApproverKey].some(key => authorization === 'Bearer ' + key)) {
    return new Response(null, { status: 401 });
  }
  const rpc = JSON.parse(request.body);
  if (rpc.method === 'notifications/initialized') return new Response(null, { status: 202 });
  let result;
  if (rpc.method === 'initialize') result = { protocolVersion: '2025-03-26' };
  else if (rpc.method === 'tools/list') result = { tools: [
    { name: 'referral_links_list', inputSchema: { properties: { q: { type: 'string' } } } },
    { name: 'referral_link_get' },
    ...(authorization === 'Bearer ' + approverKey ? [{ name: 'mcp_capabilities_get' }] : []),
  ] };
  else if (rpc.params.name === 'mcp_capabilities_get') result = { structuredContent: { channels: [referralChannel] } };
  else {
    assert.equal(rpc.params.arguments.chat_id, referralChannel);
    referralRequests.push(rpc.params);
    const item = { chat_id: referralChannel, referral_link_id: '42', name: 'Weekly Bonus', url: referralUrl };
    const data = rpc.params.name === 'referral_links_list' ? { items: [item], next_after_id: null } : item;
    result = { structuredContent: data };
  }
  return Response.json({ jsonrpc: '2.0', id: rpc.id, result });
}

function scenario() {
  return {
    blocks: [
      { id: 'start', type: 'start', message: 'Hello', position: { x: 0, y: 0 },
        buttons: [{ id: 44, text: 'Quiz' }], mediaFiles: [{ filename, originalname: 'Привіт.png', mimetype: 'image/png', size: 1 }] },
      { id: 42, name: 'Quiz', type: 'quiz', position: { x: 250, y: 10 },
        questions: [{ message: 'Question?', buttons: [{ text: 'Yes', isCorrect: true }, { text: 'No' }] }] },
    ],
    connections: [{ from: { blockId: 'start', buttonId: 44 }, to: 42 }],
  };
}

before(async () => {
  mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([Bot.init(), AdminAccount.init()]);
  await PromoCode.collection.createIndex({ code: 1 }, { unique: true });
  await AdminAccount.create({ login: 'operator', name: 'Operator', role: 'admin',
    passwordHash: await hashPassword(password) });
  await AdminAccount.create({ login: 'owner', name: 'Owner', role: 'superadmin',
    passwordHash: await hashPassword(password) });
  uploadsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'brandbot-studio-'));
  await fs.writeFile(path.join(uploadsDir, filename), 'a');
  const app = express();
  approverSettings = createApproverSettings(approverOptions);
  referrals = createStudioReferralLinks({ Bot, database: approverOptions.database, getApprover: approverSettings.getClient,
    publicUrl: 'https://brandbot.example.test', now: () => referralNow });
  app.get('/api/referrals/r/:botId/:key', referrals.redirect);
  createAdminAuth({ AdminAccount, store: new session.MemoryStore(), secret,
    allowedOrigins: [origin], secureCookies: false }).install(app);
  app.use(approverSettingsPath, createApproverSettingsRouter(approverSettings, () => {}));
  app.use(express.json());
  app.get('/api/studio/media/preview/:file', createStudioPreviews(uploadsDir, async () => {
    previewsRendered++;
    return Buffer.from('fixture preview');
  }));
  app.use('/api/studio/reports', createAdminReportRouter(models));
  app.use('/api/studio/vouchers', createAdminVoucherRouter(models));
  app.get('/api/studio/bots/:id/results/:blockId', createStudioResults({ Bot, User, QuizStats, TriviaStats, PromoCode }));
  app.use('/api/studio', createStudioRouter({ Bot, uploadsDir, referrals, reloadBot: id => restarts.push(id) }));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  await mongo?.stop();
  if (uploadsDir) {
    await fs.unlink(path.join(uploadsDir, filename));
    await fs.rmdir(uploadsDir);
  }
});

beforeEach(async () => {
  restarts.length = 0;
  referralRequests.length = 0;
  approverRequests.length = 0;
  await approverSettings.remove();
  referralNow = Date.now();
  referralUrl = 'https://campaign.example.test/go?ref=original&sig=a%20b#offer';
  await Promise.all([Bot.deleteMany({}), QuizStats.deleteMany({})]);
  await mongoose.connection.db.collection('studioReferralUrls').deleteMany({});
  await Bot.create({ id: 'bot', name: 'Example', token: fakeToken, isActive: true, editorState: scenario() });
});

async function request(path, { auth, method = 'GET', body } = {}) {
  const res = await fetch(base + path, {
    method, headers: { Origin: origin, 'X-Requested-With': 'admin-ui',
      ...(auth ? { Cookie: auth.cookie, 'X-CSRF-Token': auth.csrf } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}

async function login(account = 'operator') {
  const result = await request('/api/auth/login', { method: 'POST', body: { login: account, password } });
  assert.equal(result.status, 200);
  return { cookie: result.cookie, csrf: result.data.csrfToken };
}

test('only a superadmin can configure the encrypted ApproverBot key, which can be rotated and removed', async () => {
  const operator = await login();
  const auth = await login('owner');
  const search = () => request('/api/studio/referrals/search', { auth: operator, method: 'POST',
    body: { chatId: referralChannel, q: 'Weekly' } });
  const configure = body => request(approverSettingsPath, { auth, method: 'POST', body });
  assert.equal((await request(approverSettingsPath)).status, 401);
  assert.equal((await request(approverSettingsPath, { auth: operator, method: 'POST', body: { key: approverKey } })).status, 403);
  assert.equal((await request(approverSettingsPath, { auth: operator, method: 'DELETE' })).status, 403);
  assert.equal((await request(approverSettingsPath, { auth: { ...auth, csrf: 'invalid' }, method: 'POST', body: { key: approverKey } })).status, 403);
  assert.equal((await request(approverSettingsPath, { auth })).data.hasKey, false);
  assert.equal((await request('/api/studio/referrals/channels', { auth: operator })).data.configured, false);
  const stop = referrals.start();
  try {
    assert.equal((await search()).status, 409);
    assert.equal((await request('/api/studio/referrals/reference?chatId=' + referralChannel + '&linkId=42', { auth })).status, 409);
    assert.deepEqual(approverRequests, []);
  } finally { stop(); }

  const saved = await configure({ key: 'Bearer ' + approverKey });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.deepEqual(saved.data, { hasKey: true, channelCount: 1, channelIds: '' });
  assert.deepEqual((await request(approverSettingsPath, { auth })).data, saved.data);
  const stored = await mongoose.connection.db.collection('integrationSettings').findOne({ _id: 'approver' });
  assert.ok(stored.encryptedKey);
  assert.ok(!JSON.stringify(stored).includes(approverKey));
  const reloaded = createApproverSettings(approverOptions);
  const reloadedClient = await reloaded.getClient();
  assert.equal((await reloadedClient.get(referralChannel, '42')).url, referralUrl);
  reloadedClient.close();

  assert.equal((await configure({ key: 'rejected-key' })).status, 422);
  const unavailable = await configure({ key: 'offline-key' });
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.data.error, 'ApproverBot тимчасово недоступний. Спробуйте ще раз.');
  assert.equal((await configure({ key: nextApproverKey })).status, 422);
  assert.equal((await search()).status, 200);
  assert.equal(approverRequests.at(-1), 'Bearer ' + approverKey);
  assert.equal((await configure({ key: nextApproverKey, channelIds: referralChannel })).status, 200);
  assert.equal((await search()).status, 200);
  assert.equal(approverRequests.at(-1), 'Bearer ' + nextApproverKey);
  assert.equal((await request(approverSettingsPath, { auth, method: 'DELETE' })).data.hasKey, false);
  const lastCall = approverRequests.length;
  assert.equal((await search()).status, 409);
  assert.equal(approverRequests.length, lastCall);
});

test('ApproverBot HTTPS transport uses the fallback resolver and rejects redirects', async t => {
  const endpoint = 'https://approver.example.test/mcp/technical/';
  const transport = t.mock.method(https, 'request', (url, options, onResponse) => {
    assert.equal(url.href, endpoint);
    assert.equal(options.agent.options.lookup, lookupWithPublicFallback);
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.signal.aborted, false);
    const request = new EventEmitter();
    request.end = payload => {
      assert.equal(JSON.parse(payload).method, 'initialize');
      const response = Readable.from([]);
      response.statusCode = 307;
      response.headers = { location: 'https://other.example.test/' };
      onResponse(response);
    };
    return request;
  });
  const client = createApproverReferrals({ endpoint, key: approverKey });
  try {
    await assert.rejects(client.check(), { status: 503 });
    assert.equal(transport.mock.callCount(), 1);
  } finally {
    client.close();
  }
});

test('ApproverBot lookup, publish and sync keep the same URL button target without restarting the bot', async () => {
  await approverSettings.save({ key: approverKey });
  const searchPath = '/api/studio/referrals/search';
  const body = { chatId: referralChannel, q: 'Weekly' };
  assert.equal((await request(searchPath, { method: 'POST', body })).status, 401);
  const auth = await login();
  assert.equal((await request(searchPath, { auth, method: 'POST', body: { ...body, chatId: '-100999' } })).status, 403);
  const found = await request(searchPath, { auth, method: 'POST', body });
  assert.equal(found.status, 200);
  assert.equal(referralRequests[0].arguments.q, 'Weekly');
  assert.equal(found.data.items[0].url, referralUrl);

  const current = await request(botPath, { auth });
  const blocks = current.data.bot.blocks;
  blocks[0].buttons.push({ id: 'weekly-offer', label: 'Weekly offer', action: 'url', url: referralUrl,
    referral: { chatId: referralChannel, linkId: '42', name: 'Weekly Bonus', redirectUrl: 'https://untrusted.example.test',
      parameters: [{ key: 'ref', value: 'keep-existing' }, { key: 'utm_source', value: 'telegram' }] } });
  const saved = await request(botPath + '/draft', { auth, method: 'PUT', body: { revision: current.data.revision, blocks } });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.bot.blocks[0].buttons.at(-1).referral.redirectUrl, undefined);
  const published = await request(botPath + '/publish', { auth, method: 'POST', body: { revision: saved.data.revision } });
  assert.equal(published.status, 200, JSON.stringify(published.data));
  const [{ redirectUrl }] = published.data.bot.published[0].buttons.filter(button => button.referral).map(button => button.referral);
  const [keyboard, { messageParts }] = await Promise.all([
    import('../../demo/src/telegram-keyboard.js'), import('../../demo/src/message-format.js'),
  ]);
  const runtime = createStudioRuntime({ revision: published.data.bot.revision, blocks: published.data.bot.published }, keyboard, messageParts);
  assert.equal(runtime.keyboard(runtime.block('start')).inlineKeyboard.flat().find(button => button.text === 'Weekly offer').url,
    redirectUrl);
  const getRedirect = () => fetch(base + new URL(redirectUrl).pathname + '?ref=untrusted', { redirect: 'manual' });
  const first = await getRedirect();
  assert.equal(first.status, 302);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.equal(first.headers.get('location'), 'https://campaign.example.test/go?ref=original&sig=a%20b&utm_source=telegram#offer');

  const restartCount = restarts.length;
  referralNow += 11 * 60 * 1000;
  referralUrl = 'https://new.example.test/go?ref=rotated';
  const stop = referrals.start();
  try {
    for (let attempt = 0; attempt < 35; attempt++) {
      if ((await getRedirect()).headers.get('location')?.includes('new.example.test')) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal((await getRedirect()).headers.get('location'), 'https://new.example.test/go?ref=rotated&utm_source=telegram');
    assert.equal(restarts.length, restartCount);
  } finally {
    stop();
  }
  await Bot.updateOne({ id: 'bot' }, { $set: { isActive: false } });
  assert.equal((await getRedirect()).status, 404);
});

test('live voucher top-ups are additive and pool deletion preserves issued codes and other campaigns', async () => {
  const overview = '/api/studio/vouchers/bot';
  const quiz = overview + '/quiz/42';
  const loyalty = overview + '/loyalty/7d';
  assert.equal((await request(overview)).status, 401);
  const auth = await login();
  await PromoCode.create([
    { botId: 'bot', quizId: '42', code: 'OLD-AVAILABLE' },
    { botId: 'bot', quizId: '42', code: 'ISSUED', activated: true },
    { botId: 'other-bot', quizId: '42', code: 'OTHER-ENTRY' },
  ]);
  const importResult = await request(quiz, { auth, method: 'POST', body: { codes: ['NEW+C', 'OTHER-ENTRY', 'ISSUED', 'NEW+C'] } });
  assert.equal(importResult.status, 200, JSON.stringify(importResult.data));
  assert.deepEqual(importResult.data, { added: 1, moved: 0, issued: 1, transferable: 1, skipped: 2, availableHere: 1, protected: 0 });
  const [availability, filtered, wrongPool] = await Promise.all([
    request(overview, { auth }),
    request(quiz + '?search=%2B&status=available', { auth }),
    request(overview + '/trivia/42', { auth }),
  ]);
  assert.deepEqual(availability.data.interactive, [{ id: '42', available: 2, used: 1 }]);
  assert.equal(filtered.data.total, 1);
  assert.equal(filtered.data.rows[0].code, 'NEW+C');
  assert.equal(wrongPool.status, 404);
  const spreadsheet = await fetch(base + quiz + '/export', { headers: { Cookie: auth.cookie } });
  assert.equal(spreadsheet.status, 200);
  const workbook = new (require('exceljs').Workbook)();
  await workbook.xlsx.load(Buffer.from(await spreadsheet.arrayBuffer()));
  assert.deepEqual(workbook.worksheets[0].getColumn(1).values.slice(2), ['OLD-AVAILABLE', 'ISSUED', 'NEW+C']);
  assert.equal((await request(loyalty, { auth, method: 'POST', body: { codes: ['LOYALTY-VOUCHER'] } })).data.added, 1);
  assert.equal((await request(quiz, { auth, method: 'DELETE' })).data.deleted, 2);
  assert.equal((await request(quiz + '?status=used', { auth })).data.rows[0].code, 'ISSUED');
  assert.equal(await PromoCode.countDocuments({ botId: 'other-bot' }), 1);
  await Promise.all([PromoCode.deleteMany({}), LoyaltyPromoCode.deleteMany({})]);
});

test('voucher import transfers only confirmed unused codes and leaves other pool history intact', async () => {
  const auth = await login();
  const path = '/api/studio/vouchers/bot/quiz/42';
  const codes = ['MOVE-ME', 'TAKEN-AFTER-IMPORT', 'ALREADY-ISSUED', 'MISSING-LATER', 'RESET-ISSUED', 'PROTECTED-HERE'];
  const foreign = { botId: 'source-bot', quizId: 'old-quiz' };
  const target = { botId: 'bot', quizId: '42' };
  try {
    await PromoCode.create([
      { ...foreign, code: codes[0] },
      { ...foreign, code: codes[1] },
      { ...foreign, code: codes[2], activated: true, activatedBy: 123456 },
      { ...foreign, code: codes[4], activated: false, activatedBy: 123458, activatedAt: new Date('2026-03-01') },
      { ...target, code: codes[5], activated: false, activatedBy: 123459, activatedAt: new Date('2026-03-02') },
    ]);
    const importResult = await request(path, { auth, method: 'POST', body: { codes } });
    assert.equal(importResult.status, 200);
    assert.deepEqual(importResult.data, { added: 1, moved: 0, issued: 1, transferable: 2, skipped: 5, availableHere: 1, protected: 2 });
    assert.equal(await PromoCode.countDocuments(foreign), 4);
    await PromoCode.updateOne({ code: codes[1] }, { $set: { activated: true, activatedBy: 123457 } });
    await PromoCode.deleteOne({ code: codes[3] });

    const transfer = () => request(path, { auth, method: 'POST', body: { codes, moveUnused: true } });
    const results = await Promise.all([transfer(), transfer()]);
    assert.ok(results.every(result => result.status === 200));
    assert.deepEqual(results.map(result => result.data.moved).sort(), [0, 1]);
    assert.ok(results.every(result => result.data.issued === 2 && result.data.added === 0 && result.data.protected === 2));
    assert.equal(await PromoCode.countDocuments({ botId: 'bot', quizId: '42', code: codes[0], activated: false }), 1);
    assert.equal(await PromoCode.countDocuments({ ...foreign, activated: true }), 2);
    assert.equal(await PromoCode.countDocuments({ ...foreign, code: codes[4], activatedBy: 123458 }), 1);
    assert.equal(await PromoCode.countDocuments({ code: codes[3] }), 0);

    const [overview, list, protectedList] = await Promise.all([
      request('/api/studio/vouchers/bot', { auth }),
      request(path, { auth }),
      request(path + '?status=protected', { auth }),
    ]);
    assert.deepEqual(overview.data.interactive, [{ id: '42', available: 1, used: 0, protected: 1 }]);
    assert.equal(list.data.total, 2);
    assert.equal(list.data.available, 1);
    assert.equal(protectedList.data.total, 1);
    assert.equal(protectedList.data.rows[0].protected, true);
    assert.equal((await request(path, { auth, method: 'DELETE' })).data.deleted, 1);
    assert.equal(await PromoCode.countDocuments({ ...target, code: codes[5], activatedBy: 123459 }), 1);
  } finally {
    await PromoCode.deleteMany({ code: { $in: codes } });
  }
});

test('live reports scope dates, source filters, subscribers and activity paths to the requested bot', async () => {
  const stamp = new Date('2026-01-05T00:00:00.000Z');
  const nextDay = new Date('2026-01-06T00:00:00.000Z');
  const range = '?start=2026-01-05&end=2026-01-06';
  const report = '/api/studio/reports/bot/';
  const auth = await login();
  await Promise.all([
    User.create([
      { botId: 'bot', userId: 80, firstName: 'Ada', lastName: 'G.', firstSource: 'from-link', firstSourceDate: stamp, isSubscribed: true },
      { botId: 'bot', userId: 81, firstName: 'Other', firstSourceDate: stamp, isSubscribed: false },
      { botId: 'other-bot', userId: 80, firstSourceDate: stamp, isSubscribed: true },
      { botId: 'other-bot', userId: 81, firstSourceDate: stamp, isSubscribed: true },
    ]),
    DailyUserActivity.create([
      { botId: 'bot', date: stamp, userId: 80 }, { botId: 'bot', date: stamp, userId: 81 },
      { botId: 'bot', date: nextDay, userId: 80 },
      { botId: 'other-bot', date: stamp, userId: 80 },
    ]),
    UserNavigationPath.create([
      { botId: 'bot', userId: 80, blockId: '42', blockName: 'Quiz', timestamp: stamp, action: 'enter', sessionId: 'session' },
      { botId: 'bot', userId: 80, blockId: '42', blockName: 'Quiz', timestamp: stamp, action: 'enter', sessionId: 'session' },
      { botId: 'bot', userId: 80, blockId: '42', blockName: 'Quiz', timestamp: nextDay, action: 'enter', sessionId: 'next' },
      { botId: 'bot', userId: 81, blockId: '42', blockName: 'Quiz', timestamp: nextDay, action: 'enter', sessionId: 'other' },
    ]),
    PromoCode.create([
      { botId: 'bot', code: 'REPORT-CODE', quizId: '42', activated: true, activatedBy: 80, activatedAt: stamp },
      { botId: 'bot', code: 'REPORT-CODE-2', quizId: '42', activated: true, activatedBy: 80, activatedAt: nextDay },
      { botId: 'bot', code: 'REPORT-OUTSIDER', quizId: '42', activated: true, activatedBy: 81, activatedAt: nextDay },
    ]),
  ]);
  assert.equal((await request(report + 'activity?start=2026-02-30&end=2026-03-01', { auth })).status, 400);
  const [summary, daily, subscribers, sources, people, path] = await Promise.all([
    request('/api/studio/reports/overview' + range, { auth }),
    request(report + 'activity' + range, { auth }),
    request(report + 'activity' + range + '&members=1', { auth }),
    request(report + 'sources' + range + '&members=1', { auth }),
    request(report + 'users' + range + '&source=from-link&search=Ada+G.', { auth }),
    request(report + 'paths/80' + range, { auth }),
  ]);
  assert.equal(summary.data.active, 3);
  assert.equal(daily.data.active, 2);
  assert.equal(subscribers.data.active, 1);
  assert.deepEqual(subscribers.data.daily.map(({ when, active, vouchers }) => [when, active, vouchers]), [
    ['2026-01-05', 1, 1], ['2026-01-06', 1, 1],
  ]);
  assert.deepEqual(sources.data.sources, [{ source: 'from-link', count: 1, active: 1, sessions: 2, quizzes: 0, codes: 2 }]);
  assert.equal(people.data.total, 1);
  assert.equal(people.data.users[0].name, 'Ada G.');
  assert.equal(path.data.events[0].block, 'Quiz');
  await Promise.all([User.deleteMany({}), DailyUserActivity.deleteMany({}), UserNavigationPath.deleteMany({}), PromoCode.deleteMany({})]);
});

test('overview presets match live totals and reuse the saved snapshot across requests and restarts', async () => {
  const end = '2026-01-30';
  const clock = () => Date.parse(end + 'T09:00:00Z');
  const overview = createOverviewReports(() => mongoose.connection.db, { clock });
  await DailyUserActivity.create([
    { botId: 'bot', userId: 5, date: new Date('2026-01-03') },
    { botId: 'bot', userId: 5, date: new Date('2026-01-28') },
    { botId: 'bot', userId: 6, date: new Date('2026-01-18') },
    { botId: 'bot', userId: 7, date: new Date('2026-01-03') },
    { botId: 'second', userId: 5, date: new Date('2026-01-29') },
  ]);
  await PromoCode.create({ botId: 'bot', quizId: '42', code: 'OVERVIEW-COHORT', activated: true, activatedAt: new Date('2026-01-21') });
  try {
    const running = overview.refresh();
    assert.equal(overview.refresh(), running);
    await running;
    const { snapshotSummary } = await import('../../demo/server/snapshot-summary.js');
    for (const [start, audience] of [['2026-01-24', 2], ['2026-01-17', 3], ['2026-01-01', 4]]) {
      const report = await overview.read({ start, end });
      assert.equal(report.active, audience);
      assert.deepEqual(report, await snapshotSummary(mongoose.connection.db, new URLSearchParams({ start, end })));
    }
    const preset = { start: '2026-01-24', end };
    await DailyUserActivity.create({ botId: 'bot', userId: 999, date: new Date(end) });
    const restarted = createOverviewReports(() => mongoose.connection.db, { clock });
    assert.equal((await restarted.read(preset)).active, 2);
    await restarted.refresh();
    assert.equal((await restarted.read(preset)).active, 3);
  } finally {
    await Promise.all([DailyUserActivity.deleteMany({}), PromoCode.deleteMany({})]);
    await mongoose.connection.db.collection('admin_overview_cache').deleteMany({});
  }
});

test('Studio previews require an admin session and regenerate only when the source changes', async () => {
  const url = '/api/studio/media/preview/' + filename;
  assert.equal((await fetch(base + url)).status, 401);
  const auth = await login();
  const get = path => fetch(base + path, { headers: { Cookie: auth.cookie } });
  for (const response of await Promise.all([get(url), get(url)])) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/webp');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(await response.text(), 'fixture preview');
  }
  assert.equal(previewsRendered, 1);
  const source = path.join(uploadsDir, filename);
  await fs.appendFile(source, 'b');
  try {
    assert.equal((await get(url)).status, 200);
    assert.equal(previewsRendered, 2);
    assert.equal((await get('/api/studio/media/preview/missing.png')).status, 404);
  } finally { await fs.writeFile(source, 'a'); }
});

test('Studio uses the actual admin session and CSRF middleware without exposing the token', async () => {
  assert.equal((await request('/api/studio/bots')).status, 401);
  const auth = await login();
  const list = await request('/api/studio/bots', { auth });
  assert.equal(list.status, 200);
  assert.deepEqual(list.data, { bots: [{ id: 'bot', name: 'Example', handle: '', status: 'active' }] });
  const { data, status } = await request(botPath, { auth });
  assert.equal(status, 200);
  assert.equal(data.revision, 0);
  assert.equal(data.bot.published[1].id, '42');
  assert.match(data.bot.blocks[1].success, /с 5\+ депозитами и пополнением от 2000р за текущий или предыдущий месяц/);
  assert.equal(data.bot.blocks[1].failure, '❌ Квест завершен. Попробуйте еще раз!');
  assert.equal(data.bot.blocks[0].assets[0].url, '/uploads/' + filename);
  assert(!JSON.stringify(data).includes(fakeToken));
  const denied = await request(botPath + '/draft', { method: 'PUT', auth: { ...auth, csrf: 'bad' },
    body: { revision: 0, blocks: data.bot.blocks } });
  assert.equal(denied.status, 403);
});

test('Studio saves drafts atomically and publishes native and legacy graphs without changing tokens or attempt history', async () => {
  const auth = await login();
  const seed = await request(botPath, { auth });
  const blocks = seed.data.bot.blocks;
  blocks[0].title = 'New opening';
  blocks[0].textFormatted = true;
  blocks[0].buttons[0].placement = 'inline';
  blocks[1].success = 'Собственный текст акции';
  await QuizStats.create({ botId: 'bot', blockId: '42', userId: 13, correctAnswers: 1,
    totalQuestions: 1, percentage: 100, completionTime: 3 });
  // Concurrent revision-zero saves must not overwrite each other.
  const save = () => request(botPath + '/draft', { auth, method: 'PUT', body: { revision: 0, blocks, token: 'ignore-this' } });
  assert.deepEqual((await Promise.all([save(), save()])).map(result => result.status).sort(), [200, 409]);
  const draft = await Bot.findOne({ id: 'bot' }).lean();
  assert.deepEqual(draft.editorState, scenario());
  assert.equal(draft.token, fakeToken);
  assert.equal(draft.studioDraft.blocks[0].title, 'New opening');
  assert.equal(restarts.length, 0);

  const result = await request(botPath + '/publish', { auth, method: 'POST', body: { revision: 1 } });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.revision, 2);
  assert.equal(result.data.bot.revision, 2);
  assert.equal(result.data.restartPending, true);
  assert.deepEqual(restarts, ['bot']);
  const published = await Bot.findOne({ id: 'bot' }).lean();
  assert.equal(published.editorState.blocks[1].id, 42);
  assert.equal(published.editorState.blocks[1].questions[0].buttons[0].isCorrect, true);
  assert.deepEqual(published.editorState.connections, scenario().connections);
  assert.equal(published.editorState.studio.blocks[0].buttons[0].placement, 'inline');
  assert.equal(published.editorState.studio.blocks[1].success, 'Собственный текст акции');
  assert.equal(published.editorState.studio.blocks[0].assets[0].filename, filename);
  assert.equal(published.token, fakeToken);
  assert.equal(await QuizStats.countDocuments({ botId: 'bot', blockId: '42' }), 1);

  const publishedDraft = result.data.bot.blocks;
  const archivedCampaigns = { '42': { block: publishedDraft[1], when: '2026-01-01T00:00:00.000Z' } };
  const archived = await request(botPath + '/draft', { auth, method: 'PUT',
    body: { revision: 2, blocks: publishedDraft, archivedCampaigns } });
  assert.equal(archived.status, 200, JSON.stringify(archived.data));
  const afterArchive = await request(botPath + '/publish', { auth, method: 'POST', body: { revision: 3 } });
  assert.equal(afterArchive.status, 200, JSON.stringify(afterArchive.data));
  assert.deepEqual(afterArchive.data.bot.published.map(block => block.id), ['start']);
  const results = await request(botPath + '/results/42', { auth });
  assert.equal(results.status, 200);
  assert.equal(results.data.attempts, 1);
  assert.equal(results.data.successes, 1);
});

test('Studio rejects invalid publication with its block ID and leaves the live scenario unchanged', async () => {
  const auth = await login();
  const { data } = await request(botPath, { auth });
  const blocks = data.bot.blocks;
  blocks[0].buttons[0].target = '';
  const saved = await request(botPath + '/draft', { auth, method: 'PUT', body: { revision: 0, blocks } });
  assert.equal(saved.status, 200);
  const rejected = await request(botPath + '/publish', { auth, method: 'POST', body: { revision: 1 } });
  assert.equal(rejected.status, 422);
  assert.equal(rejected.data.blockId, 'start');
  assert.deepEqual((await Bot.findOne({ id: 'bot' }).lean()).editorState, scenario());
  assert.equal(restarts.length, 0);
});

test('Studio rejects arbitrary media paths and reports missing uploads before publication', async () => {
  const auth = await login();
  const { data } = await request(botPath, { auth });
  const blocks = data.bot.blocks;
  blocks[0].assets = [{ filename: '../outside.png', name: 'image', type: 'image/png' }];
  assert.equal((await request(botPath + '/draft', { auth, method: 'PUT', body: { revision: 0, blocks } })).status, 422);
  blocks[0].assets = [{ filename: 'missing.png', name: 'Missing', type: 'image/png' }];
  assert.equal((await request(botPath + '/draft', { auth, method: 'PUT', body: { revision: 0, blocks } })).status, 200);
  const rejected = await request(botPath + '/publish', { auth, method: 'POST', body: { revision: 1 } });
  assert.equal(rejected.status, 422);
  assert.equal(rejected.data.blockId, 'start');
  assert.deepEqual((await Bot.findOne({ id: 'bot' }).lean()).editorState, scenario());
});

test('Studio preserves published legacy deep links until archive or removal without applying their draft edits', async () => {
  const legacy = scenario();
  legacy.blocks.push(
    { id: 67, name: 'Legacy direct', type: 'message', message: 'Published message', buttons: [] },
    { id: 78, name: 'Legacy remove', type: 'message', message: 'Published message', buttons: [] },
  );
  await Bot.updateOne({ id: 'bot' }, { $set: { editorState: legacy } });
  const auth = await login();
  const { data } = await request(botPath, { auth });
  const blocks = data.bot.blocks;
  const direct = blocks.find(block => block.id === '67');
  direct.text = 'This disconnected edit is not published yet';
  direct.buttons = [{ id: 'invalid', label: '', target: '' }];
  blocks.splice(blocks.findIndex(block => block.id === '78'), 1);
  const saved = await request(botPath + '/draft', { auth, method: 'PUT', body: { revision: 0, blocks } });
  assert.equal(saved.status, 200);
  const published = await request(botPath + '/publish', { auth, method: 'POST', body: { revision: 1 } });
  assert.equal(published.status, 200, JSON.stringify(published.data));
  assert.deepEqual(published.data.bot.legacyDirectIds, ['67']);
  assert.equal(published.data.bot.published.find(block => block.id === '67').text, 'Published message');
  assert.equal(published.data.bot.blocks.find(block => block.id === '67').text, direct.text);
  assert(!published.data.bot.published.some(block => block.id === '78'));
  const savedEditor = await Bot.findOne({ id: 'bot' }).lean();
  assert.equal(savedEditor.editorState.blocks.find(block => block.id === 67).message, 'Published message');

  const archivedCampaigns = { '67': { block: direct, when: new Date().toISOString() } };
  const archived = await request(botPath + '/draft', { auth, method: 'PUT', body: { revision: 2, blocks, archivedCampaigns } });
  assert.equal(archived.status, 200);
  const after = await request(botPath + '/publish', { auth, method: 'POST', body: { revision: 3 } });
  assert.equal(after.status, 200);
  assert.deepEqual(after.data.bot.legacyDirectIds, []);
  assert(!after.data.bot.published.some(block => block.id === '67'));
  assert.equal(after.data.bot.archivedCampaigns['67'].block.id, '67');
});
