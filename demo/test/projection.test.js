import assert from 'node:assert/strict';
import test from 'node:test';
import { projectWorkspace } from '../server/projection/index.js';

const when = new Date('2026-11-29T12:00:00.000Z');
const bot = {
  id: 'fixture', name: 'Imported bot', token: 'test-9', isActive: true, createdAt: when,
  editorState: {
    blocks: [
      { id: 'start', message: 'Welcome', position: { x: -500, y: 50 },
        buttons: [{ id: 1, text: 'Start quiz' }, { id: 2, text: 'Read', url: 'https://example.test/path' }],
        mediaFiles: [{ path: '/uploads/welcome.png', mimetype: 'image/png' }] },
      { id: 22, type: 'quiz', message: 'Question', position: { x: 0, y: 200 },
        questions: [{ message: 'Question', buttons: [{ text: 'A', isCorrect: true }, { text: 'B' }] }],
        finalSuccessMessage: 'Done', returnToStartOnComplete: true },
    ],
    connections: [{ from: { blockId: 'start', buttonId: 1 }, to: 22 }],
  },
};

test('product scenarios are mapped with normalized positions, attached links and isolated keys', () => {
  const state = projectWorkspace({ bots: [bot] });
  const imported = state.bots[0];
  assert.equal(imported.status, 'active');
  assert.equal(imported.demoToken, 'test-9');
  assert.equal(Object.hasOwn(imported, 'token'), false);
  const [start, quiz] = imported.blocks;
  assert.deepEqual(start.buttons.map(button => button.target), ['22', 'url']);
  assert.equal(start.buttons[1].url, 'https://example.test/path');
  assert.equal(start.x, 36);
  assert.equal(quiz.x, 536);
  assert.equal(quiz.questions[0].correct, 0);
  assert.equal(quiz.text, '');
  assert.deepEqual(start.assets, [{ name: 'welcome.png', type: 'image/png', kind: 'image', size: 0, unavailable: true }]);
  assert.notEqual(imported.published[0], start);
  assert.deepEqual(imported.versions[0].blocks, imported.published);
});

test('campaign records keep their keys, history and local-only access', () => {
  const state = projectWorkspace({ bots: [bot],
    users: [{ botId: 'fixture', userId: 42, firstName: 'Person', isSubscribed: true, firstSourceDate: when }],
    quizzes: [{ _id: 'quiz', botId: 'fixture', userId: 42, blockId: 22, correctAnswers: 1, totalQuestions: 1,
      completedAt: when, answers: [{ questionIndex: 0, answer: 'A', isCorrect: true }] }],
    quizCodes: [{ _id: 'code', botId: 'fixture', quizId: 22, activated: true, activatedBy: 42, activatedAt: when, code: 'TEST-VOUCHER' }],
    configs: [{ botId: 'fixture', isEnabled: true, messages: { '7d': { enabled: true, message: 'Reward' } } }],
    checkJobs: [{ _id: 'job', botId: 'fixture', status: 'running', period: '7d', checked: 3 }],
    paths: [{ _id: 'event', botId: 'fixture', userId: 42, blockId: 'start', action: 'exit', buttonId: 1, timestamp: when }],
    daily: [{ botId: 'fixture', date: when, activeUsers: 123, totalButtonClicks: 44 }],
    giveaways: [{ _id: 'giveaway', botId: 'fixture', createdAt: when, status: 'completed',
      participants: [{ userId: 42, firstName: 'Person', weight: 2 }],
      prizes: [{ placeStart: 1, placeEnd: 1, name: 'Reward', winner: { userId: 42 } }] }],
    counts: { users: { fixture: 123 }, quiz: { fixture: 456 }, quizIssued: { fixture: 78 } },
  });
  assert.equal(state.bots[0].users, 123);
  assert.equal(state.bots[0].completions, 456);
  assert.equal(state.bots[0].vouchers, 78);
  assert.equal(state.attempts[0].code, 'TEST-VOUCHER');
  assert.equal(state.attempts[0].name, 'Person');
  assert.equal(state.attempts[0].answers[0].question, 'Question');
  assert.equal(state.codes[0].usedBy, '42');
  assert.equal(state.loyalty.fixture.rewards['7 днів'].message, 'Reward');
  assert.equal(state.checks.fixture.state, 'cancelled');
  assert.equal(state.giveaways[0].winners[0].place, 1);
  assert.equal(state.giveaways[0].winners[0].weight, 2);
  assert.equal(state.activity[0].type, 'click');
  assert.equal(state.archive.daily[0].active, 123);
  assert.equal(state.team[0].id, 'owner');
  assert.equal(state.team.length, 1);
});
