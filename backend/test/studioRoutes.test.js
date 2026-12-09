const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test, before, after, beforeEach } = require('node:test');
const express = require('express');
const session = require('express-session');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { Bot, User, QuizStats, TriviaStats, PromoCode } = require('../models');
const { AdminAccount } = require('../adminModels');
const { hashPassword } = require('../adminPasswords');
const { createAdminAuth } = require('../adminAuth');
const { createStudioRouter } = require('../studioRoutes');
const { createStudioResults } = require('../studioResults');

const origin = 'http://localhost:3000';
const password = 'studio-local-test-password';
const fakeToken = 'local-only-studio-token';
const botPath = '/api/studio/bots/bot';
const filename = 'media-10000-1.png';
const restarts = [];
let mongo, server, uploadsDir, base;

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
  await AdminAccount.create({ login: 'operator', name: 'Operator', role: 'admin',
    passwordHash: await hashPassword(password) });
  uploadsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'brandbot-studio-'));
  await fs.writeFile(path.join(uploadsDir, filename), 'a');
  const app = express();
  createAdminAuth({ AdminAccount, store: new session.MemoryStore(), secret: 'studio-test-only-session-secret-long-enough',
    allowedOrigins: [origin], secureCookies: false }).install(app);
  app.use(express.json());
  app.get('/api/studio/bots/:id/results/:blockId', createStudioResults({ Bot, User, QuizStats, TriviaStats, PromoCode }));
  app.use('/api/studio', createStudioRouter({ Bot, uploadsDir, reloadBot: id => restarts.push(id) }));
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
  await Promise.all([Bot.deleteMany({}), QuizStats.deleteMany({})]);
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

async function login() {
  const result = await request('/api/auth/login', { method: 'POST', body: { login: 'operator', password } });
  assert.equal(result.status, 200);
  return { cookie: result.cookie, csrf: result.data.csrfToken };
}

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
