import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { createDemo, periods, workbookBuffer } from '../src/data.js';
import { advanceJobs, cancelJob, chatRewards, fillWinners, logChat, migrateDemo, newJob, prizeSlots, publishScenario, recordAttempt, removeDraftBlocks, setWinner, startTarget } from '../src/domain.js';
import { loyaltyPeriods, saveLoyaltyPeriod } from '../src/loyalty-periods.js';
import { voucherPools, vouchersHref } from '../src/voucher-pools.js';
import { markers, messageParts, messagePlainText, toggleMessageFormat } from '../src/message-format.js';
import { buttonPlacement, buttonUrl, keyboardColumns } from '../src/telegram-keyboard.js';
import { activeScenario, archivedCampaign, interactiveBlocks, setBlocksArchived } from '../src/campaign-archive.js';
import { makeDemoCredential, readWorkspace, saveWorkspace, validDemoPassword } from '../src/local-store.js';
import { periodBounds, reportActivity, reportSheets } from '../src/reports.js';

const now = Date.now();
const workspace = () => migrateDemo(createDemo());

test('existing workspaces keep their settings and attachments through migration and persistence', () => {
  const legacy = createDemo();
  legacy.bots[0].blocks[0].media = { name: 'legacy.png', url: 'data:image/png;base64,abc' };
  legacy.bots[0].blocks[0].title = 'My draft';
  const store = new Map();
  const storage = { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) };
  saveWorkspace(legacy, storage);
  const state = readWorkspace(storage);
  assert.equal(state.bots[0].blocks[0].title, 'My draft');
  assert.deepEqual(state.bots[0].blocks[0].media, legacy.bots[0].blocks[0].media);
  assert.deepEqual(state.bots[0].versions[0].blocks, legacy.bots[0].published);
  assert.deepEqual(prizeSlots(state.giveaways[0].prizes).map(p => p.place), [1, 2, 3]);
  assert.equal(migrateDemo(state), state);
});

test('loyalty resumes in batches and assigns at most one voucher per person and period', () => {
  const state = workspace();
  const botId = 'pulse';
  state.codes = state.codes.filter(code => !code.usedBy);
  const started = newJob(state, botId, null, 'manual', now, 'test');
  assert.deepEqual(started.checks[botId].selected, periods.slice(0, 3));
  const partial = advanceJobs(started, now, 5);
  assert.equal(partial.checks[botId].checked, 5);
  assert.equal(advanceJobs(cancelJob(partial, botId, now), now).checks[botId].checked, 5);
  const done = advanceJobs(partial, now, 1000);
  const result = done.checks[botId];
  assert.equal(result.state, 'done');
  assert.ok(result.issued > 0 && result.skipped > 0 && result.empty > 0);
  const assigned = done.codes.filter(c => c.botId === botId && c.usedBy);
  assert.equal(assigned.length, new Set(assigned.map(c => c.scope + '/' + c.usedBy)).size);
  assert.ok(assigned.every(c => done.people.find(p => p.id === c.usedBy).subscribed));
  assert.match(chatRewards(done, botId, assigned[0].usedBy), new RegExp(assigned[0].code));
  const again = advanceJobs(newJob(done, botId, null, 'manual', now, 'repeat'), now, 1000);
  assert.equal(again.checks[botId].issued, 0);
  assert.equal(again.checks[botId].already, result.issued);
  assert.equal(again.codes, done.codes);
  assert.equal(again.bots, done.bots);
  assert.equal(newJob(again, botId, periods.at(-1), 'manual', now, 'disabled'), again);
});

test('a paused subscription contributes only actual membership time before a loyalty sweep', () => {
  const state = workspace();
  const botId = 'pulse';
  state.people = [{ id: 'member', botId, subscribed: false, loyaltyStartedAt: new Date(now - 172800000).toISOString(),
    lastUnsubscribedAt: new Date(now - 90000000).toISOString(), pausedTime: 60000 }];
  state.loyalty[botId].requires = false;
  const checked = advanceJobs(newJob(state, botId, periods[1], 'manual', now, 'paused'), now);
  assert.equal(checked.checks[botId].issued, 0);
  assert.equal(checked.checks[botId].skipped, 1);
  assert.equal(checked.codes, state.codes);
});

test('only active bots start automatic loyalty sweeps', () => {
  const state = workspace();
  state.loyalty.pulse.auto = true;
  state.loyalty.orbit.auto = true;
  state.bots.find(bot => bot.id === 'orbit').status = 'paused';
  const next = advanceJobs(state, now);
  assert.equal(next.checks.pulse.mode, 'auto');
  assert.equal(next.checks.orbit, undefined);
  assert.ok(next.loyalty.pulse.nextCheckAt > now);
});

test('custom loyalty periods drive checks and retain their voucher scope when edited', () => {
  const state = workspace();
  const botId = 'pulse', scope = 'period-custom', hour = 3600000;
  state.people = [
    { id: 'ready', botId, subscribed: true, joined: new Date(now - 2 * hour).toISOString() },
    { id: 'early', botId, subscribed: true, joined: new Date(now - hour).toISOString() },
  ];
  const settings = { name: 'Two hours', amount: 2, unit: 'hour', enabled: true, message: 'Your reward' };
  const config = state.loyalty[botId];
  state.loyalty[botId] = saveLoyaltyPeriod(config, scope, settings);
  state.codes = ['A', 'B'].map(code => ({ id: code, botId, scope, code, usedBy: '' }));
  assert.equal(loyaltyPeriods(config).find(period => period.id === periods[1]).threshold, 24 * hour);
  assert.equal(loyaltyPeriods(state.loyalty[botId]).at(-1).threshold, 2 * hour);
  assert.throws(() => saveLoyaltyPeriod(config, scope, { ...settings, amount: 1.5 }));

  const started = newJob(state, botId, scope, 'manual', now, 'custom');
  started.loyalty[botId] = saveLoyaltyPeriod(started.loyalty[botId], scope, { ...settings, name: 'Renamed', amount: 1 });
  const first = advanceJobs(started, now);
  assert.equal(first.checks[botId].issued, 1);
  assert.equal(first.codes.find(code => code.usedBy === 'ready').scope, scope);
  assert.match(chatRewards(first, botId, 'ready'), /Renamed · Your reward/);

  first.loyalty[botId].auto = true;
  first.loyalty[botId].nextCheckAt = now;
  const next = advanceJobs(first, now);
  assert.equal(next.checks[botId].mode, 'auto');
  assert.ok(next.checks[botId].selected.includes(scope));
  assert.equal(next.codes.find(code => code.usedBy === 'early').scope, scope);
  assert.equal(next.codes.filter(code => code.usedBy === 'ready').length, 1);
});

test('voucher pool overview groups existing stock by bot and shows destinations with no codes', () => {
  const published = [{ id: 'weekly', type: 'quiz', title: 'Published quiz' }];
  const bot = { id: 'one', published, blocks: [
    { ...published[0], title: 'Draft quiz title' }, { id: 'trivia', type: 'trivia', title: 'Trivia' },
  ] };
  const config = saveLoyaltyPeriod({ rewards: {} }, 'period-test', {
    name: 'Loyal member', amount: 2, unit: 'day', enabled: false, message: '',
  });
  const codes = [
    { botId: 'one', scope: 'weekly', usedBy: 'member' },
    { botId: 'one', scope: 'weekly', usedBy: '' },
    { botId: 'two', scope: 'weekly', usedBy: '' },
    { botId: 'one', scope: 'period-test', usedBy: '' },
  ];
  const pools = voucherPools(bot, config, codes);
  assert.deepEqual(pools.map(({ name, kind, available, used }) => [name, kind, available, used]), [
    ['Draft quiz title', 'quiz', 1, 1], ['Trivia', 'trivia', 0, 0], ['Loyal member', 'loyalty', 1, 0],
  ]);
  assert.equal(vouchersHref(bot.id, 'loyalty', '24 години'), '#vouchers/one?kind=loyalty&scope=24+%D0%B3%D0%BE%D0%B4%D0%B8%D0%BD%D0%B8');
});

test('active voucher pools require a published path from start or an enabled loyalty period', () => {
  const start = { id: 'start', type: 'start', buttons: [{ target: 'menu' }, { target: 'external', url: 'https://example.com' }] };
  const menu = { id: 'menu', type: 'message', buttons: [{ target: 'start' }, { target: 'trivia' }] };
  const trivia = { id: 'trivia', type: 'trivia', successTarget: 'quiz' };
  const quiz = { id: 'quiz', type: 'quiz' };
  const archived = { id: 'archived', type: 'quiz', buttons: [{ target: 'menu' }] };
  const external = { id: 'external', type: 'quiz' };
  const published = [start, menu, trivia, quiz, archived, external];
  const blocks = [...published, { id: 'draft', type: 'quiz' }];
  const bot = { id: 'one', status: 'active', blocks, published };
  const config = { enabled: true, rewards: { '24 години': { enabled: true }, '7 днів': { enabled: false } } };
  const activeIds = (bot, config) => voucherPools(bot, config, []).filter(pool => pool.active).map(pool => pool.id);
  assert.deepEqual(activeIds(bot, config), ['quiz', 'trivia', '24 години']);
  assert.deepEqual(activeIds({ ...bot, status: 'paused' }, config), []);
  assert.deepEqual(activeIds(bot, { ...config, enabled: false }), ['quiz', 'trivia']);
});

test('message formatting keeps existing plain text and links readable and never treats raw text as HTML', () => {
  const text = '<b>markup</b> **before** and [valid](https://example.com) [bad](javascript:alert)';
  const plain = messageParts(text);
  assert.equal(plain[0].text, '<b>markup</b> **before** and ');
  assert.equal(plain.find(part => part.type === 'link').url, 'https://example.com/');
  assert.deepEqual(messageParts(text, true).filter(part => part.type === 'bold'), [{ type: 'bold', text: 'before' }]);
  assert.equal(messagePlainText('**Bold _italic_** ++underlined++ ~~struck~~', true), 'Bold italic underlined struck');
  const formatted = toggleMessageFormat('Hello there', 6, 11, markers.bold);
  assert.deepEqual(formatted, { value: 'Hello **there**', start: 8, end: 13 });
  assert.deepEqual(toggleMessageFormat(formatted.value, formatted.start, formatted.end, markers.bold),
    { value: 'Hello there', start: 6, end: 11 });
});

test('publication validates transitions and keeps a detached history snapshot', () => {
  const bot = workspace().bots[0];
  bot.blocks[0].buttons[0].target = 'missing';
  assert.throws(() => publishScenario(bot, now), { message: /кнопки/, blockId: bot.blocks[0].id });
  bot.blocks[0].buttons[0].target = bot.blocks[1].id;
  const publication = publishScenario(bot, now);
  assert.equal(publication.revision, 2);
  bot.blocks[0].title = 'New unsaved draft';
  assert.notEqual(publication.versions[1].blocks[0].title, bot.blocks[0].title);
  const { block, source } = startTarget('Instagram:pulse-trivia', publication.published);
  assert.equal(block.id, 'pulse-trivia');
  assert.equal(source, 'Instagram');
  assert.equal(startTarget('newsletter:unknown', publication.published).block.type, 'start');
  assert.equal(startTarget('newsletter:loyalty', publication.published).loyalty, true);
});

test('publication skips disconnected branches and validates configured routes into them', () => {
  const bot = workspace().bots[0];
  const [start, message, , trivia] = bot.blocks;
  const orphan = { ...message, id: 'orphan', buttons: [{ id: 'broken', label: 'Broken', target: '' },
    { id: 'to-cycle', label: 'Cycle', target: 'cycle' }] };
  const cycle = { ...message, id: 'cycle', buttons: [{ id: 'back-to-orphan', label: 'Back', target: orphan.id }] };
  const direct = { ...message, id: 'direct', buttons: [], directEntry: true };
  const deep = { ...message, id: 'deep', buttons: [] };
  const deepText = { ...message, id: 'deep-text', buttons: [] };
  const after = { ...message, id: 'after', buttons: [] };
  const command = { ...trivia, command: '/bonus', successTarget: after.id };
  message.buttons = [];
  message.text = '**[Далі](https://t.me/' + bot.handle + '?start=deep-text)**';
  message.textFormatted = true;
  start.buttons.push({ id: 'deep', label: 'Own bot link', target: 'url', url: 'https://t.me/' + bot.handle + '?start=menu%3Adeep' },
    { id: 'other', label: 'Another bot link', target: 'url', url: 'https://t.me/other_test_bot?start=orphan' });
  bot.blocks = [start, message, orphan, cycle, direct, deep, deepText, command, after];

  const publication = publishScenario(bot, now);
  assert.deepEqual(publication.published.map(block => block.id), [start.id, message.id, direct.id, deep.id, deepText.id, command.id, after.id]);
  assert.equal(bot.blocks.find(block => block.id === orphan.id), orphan);

  orphan.command = 'old_campaign';
  assert.throws(() => publishScenario(bot, now), { blockId: orphan.id });
  orphan.command = '';
  command.successTarget = orphan.id;
  assert.throws(() => publishScenario(bot, now), { blockId: orphan.id });
});

test('archiving a quiz suspends its entry points and vouchers while keeping history attached to the same ID', () => {
  const state = workspace();
  const bot = state.bots[0];
  const quiz = bot.blocks.find(block => block.type === 'quiz');
  const trivia = bot.blocks.find(block => block.type === 'trivia');
  trivia.successTarget = quiz.id;
  const archivedBot = setBlocksArchived(bot, [quiz.id], true, now);
  assert.equal(setBlocksArchived(archivedBot, [quiz.id], true, now), archivedBot);
  assert.equal(archivedBot.blocks, bot.blocks);
  assert.equal(archivedBot.published, bot.published);
  assert.deepEqual(archivedCampaign(archivedBot, quiz.id).block, quiz);
  assert.notEqual(archivedCampaign(archivedBot, quiz.id).block, quiz);
  assert.equal(interactiveBlocks(archivedBot, 'quiz')[0].id, quiz.id);

  const active = activeScenario(archivedBot.blocks, archivedBot.archivedCampaigns);
  assert.ok(!active.some(block => block.id === quiz.id));
  assert.ok(!active.some(block => block.buttons.some(button => button.target === quiz.id)));
  assert.equal(active.find(block => block.id === trivia.id).successTarget, '');
  assert.equal(startTarget(quiz.id, active).block.type, 'start');
  const before = voucherPools(bot, state.loyalty[bot.id], state.codes).find(pool => pool.id === quiz.id);
  const after = voucherPools(archivedBot, state.loyalty[bot.id], state.codes).find(pool => pool.id === quiz.id);
  assert.deepEqual(after, { ...before, active: false });

  const restored = setBlocksArchived(archivedBot, [quiz.id], false, now);
  assert.equal(archivedCampaign(restored, quiz.id), undefined);
  assert.equal(activeScenario(restored.blocks, restored.archivedCampaigns), bot.blocks);
});

test('archived quizzes survive publication and version changes and can return as drafts', () => {
  const state = workspace();
  const bot = state.bots[0];
  const quiz = bot.blocks.find(block => block.type === 'quiz');
  const archived = setBlocksArchived(bot, [quiz.id], true, now);
  const publication = publishScenario(archived, now);
  assert.ok(!publication.published.some(block => block.id === quiz.id));
  assert.ok(!publication.published.some(block => block.buttons.some(button => button.target === quiz.id)));

  const replacedDraft = { ...archived, ...publication, blocks: publication.published };
  assert.deepEqual(interactiveBlocks(replacedDraft, 'quiz'), [quiz]);
  const person = state.people.find(item => item.botId === bot.id);
  const event = { botId: bot.id, personId: person.id, blockId: quiz.id, type: 'enter', sessionId: 'quiz-path', when: new Date(now).toISOString() };
  const report = reportActivity({ ...state, bots: [replacedDraft], activity: [event] }, { botId: bot.id });
  assert.equal(report.blocks[0].title, quiz.title);
  const restored = setBlocksArchived(replacedDraft, [quiz.id], false, now);
  assert.deepEqual(restored.blocks.find(block => block.id === quiz.id), quiz);
  assert.equal(restored.published, publication.published);
});

test('message blocks can be archived and restored without changing their content or connections', () => {
  const bot = workspace().bots[0];
  const [start, message] = bot.blocks;
  assert.equal(message.type, 'message');
  assert.ok(start.buttons.some(button => button.target === message.id));
  assert.equal(setBlocksArchived(bot, [start.id], true, now), bot);
  const archived = setBlocksArchived(bot, [message.id], true, now);
  const active = activeScenario(archived.blocks, archived.archivedCampaigns);
  assert.ok(!active.some(block => block.id === message.id));
  assert.ok(!active[0].buttons.some(button => button.target === message.id));
  assert.equal(archived.blocks, bot.blocks);
  assert.equal(setBlocksArchived(archived, [message.id], false, now).blocks, bot.blocks);
});

test('batch archive and draft deletion process eligible blocks once and preserve publication and history', () => {
  const bot = workspace().bots[0];
  const [start, message, quiz, trivia] = bot.blocks;
  trivia.successTarget = quiz.id;
  const ids = [start.id, message.id, quiz.id, quiz.id, 'missing'];

  const archived = setBlocksArchived(bot, ids, true, now);
  assert.deepEqual(Object.keys(archived.archivedCampaigns), [message.id, quiz.id]);
  assert.equal(archived.blocks, bot.blocks);
  assert.equal(archived.published, bot.published);
  assert.equal(archived.versions, bot.versions);
  assert.equal(setBlocksArchived(archived, ids, true, now), archived);
  assert.equal(removeDraftBlocks(archived, ids), archived);

  const deleted = removeDraftBlocks(bot, ids);
  assert.equal(deleted.blocks[0].id, start.id);
  assert.ok(deleted.blocks.some(block => block.id === trivia.id));
  assert.ok(!deleted.blocks.some(block => [message.id, quiz.id].includes(block.id)));
  assert.ok(!deleted.blocks.some(block => block.buttons.some(button => [message.id, quiz.id].includes(button.target))));
  assert.equal(deleted.blocks.find(block => block.id === trivia.id).successTarget, '');
  assert.equal(deleted.published, bot.published);
  assert.equal(deleted.versions, bot.versions);
  assert.doesNotThrow(() => publishScenario(deleted, now));
  assert.equal(removeDraftBlocks(bot, [message.id], { keepButtons: true }).blocks[0].buttons[0].target, '');
});

test('mixed keyboards preserve legacy placement defaults and save independent button settings', () => {
  const bot = workspace().bots[0];
  const [start, next] = bot.blocks;
  const action = { id: 'action', label: 'Open', target: next.id };
  const inline = { ...action, placement: 'inline', style: 'danger', icon_custom_emoji_id: '9007199254740993' };
  const reply = { ...action, id: 'reply', placement: 'reply', style: 'success' };
  const link = { id: 'link', label: 'Telegram', target: 'url', url: 'tg://user?id=42' };
  const copy = { id: 'copy', label: 'Copy', action: 'copy_text', value: 'PROMO' };
  assert.equal(buttonPlacement(action, start), 'reply');
  assert.equal(buttonPlacement(action, { ...start, keyboardMode: 'inline' }), 'inline');
  assert.equal(buttonPlacement(link, start), 'inline');
  assert.equal(buttonUrl(link), 'tg://user?id=42');
  assert.equal(buttonUrl({ ...link, url: 'javascript:alert(1)' }), '');
  assert.equal(keyboardColumns({ keyboardColumns: 3 }, 'reply'), 3);
  Object.assign(start, { buttons: [inline, reply, link, copy], inlineColumns: 4, replyColumns: 1, replyKeyboard: { resize_keyboard: true } });
  assert.deepEqual(start.buttons.map(button => buttonPlacement(button, start)), ['inline', 'reply', 'inline', 'inline']);
  assert.equal(keyboardColumns(start, 'inline'), 4);
  assert.equal(keyboardColumns(start, 'reply'), 1);
  assert.deepEqual(publishScenario(bot, now).published[0], start);
  copy.value = '';
  assert.throws(() => publishScenario(bot, now), /кнопки/);
  copy.value = 'PROMO';
  inline.icon_custom_emoji_id = '🙂';
  assert.throws(() => publishScenario(bot, now), /кнопки/);
});

test('quiz retries reuse the issued voucher and reports reflect recorded events and time bounds', () => {
  const actor = { id: 'test', name: 'Demo tester' };
  const state = workspace();
  const block = state.bots[0].blocks.find(b => b.type === 'quiz');
  const progress = logChat(state, { botId: 'pulse', actor, sessionId: 'test-session', source: 'Test source', now, events: [
    { type: 'start', blockId: 'pulse-start' }, { type: 'click', buttonId: 'test-click', buttonTitle: 'Real button' }, { type: 'enter', blockId: block.id },
  ] });
  const attempt = { actor, block, botId: 'pulse', id: 'try-1', now, elapsedMs: 5300, success: true, score: 100,
    answers: [{ question: 'Question', answer: 'Answer', correct: true }] };
  const first = recordAttempt(progress, attempt);
  const repeat = recordAttempt(first.state, { ...attempt, id: 'try-2' });
  assert.ok(first.code);
  assert.equal(repeat.code, first.code);
  assert.equal(repeat.state.codes.filter(code => code.usedBy === 'demo-tester-test').length, 1);
  assert.equal(repeat.state.attempts[0].duration, 5);
  const report = reportActivity(repeat.state, { botId: 'pulse', ...periodBounds(7) });
  assert.ok(report.sources.some(row => row.source === 'Test source' && row.codes === 1 && row.quizzes === 2));
  assert.equal(report.buttons.find(button => button.id === 'test-click').count, 1);
  assert.equal(reportActivity(repeat.state, { botId: 'pulse', end: '2000-01-01' }).events.length, 0);
});

test('weighted lottery fills empty places without changing manual selections or duplicating winners', () => {
  const giveaway = workspace().giveaways[0];
  const chosen = giveaway.participants[0].id;
  giveaway.winners = setWinner(giveaway, 1, chosen);
  assert.throws(() => setWinner(giveaway, 2, chosen), /уже має приз/);
  const drawn = fillWinners(giveaway, true, () => .999);
  assert.equal(drawn[0].id, chosen);
  assert.equal(drawn[1].id, giveaway.participants.at(-1).id);
  assert.equal(new Set(drawn.map(w => w.id)).size, 3);
  assert.throws(() => prizeSlots([...giveaway.prizes, { name: 'Overlap', from: 1, to: 2 }]), /кількох призах/);
});

test('local password verification uses the generated credential', async () => {
  const password = 'demo-test-only-long';
  const credential = await makeDemoCredential(password);
  assert.notEqual(credential.digest, password);
  assert.equal(await validDemoPassword(password, credential), true);
  assert.equal(await validDemoPassword('incorrect-password', credential), false);
  await assert.rejects(makeDemoCredential('short'), /12/);
});

test('the exported Excel workbook can be read with its sheets and numbers intact', async () => {
  const report = reportActivity(workspace(), periodBounds(30));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await workbookBuffer(reportSheets(report)));
  assert.equal(workbook.worksheets.length, 7);
  assert.equal(workbook.getWorksheet('Огляд').getCell('B2').value, report.participants.length);
  assert.ok(workbook.getWorksheet('Маршрути').rowCount > 1);
});
