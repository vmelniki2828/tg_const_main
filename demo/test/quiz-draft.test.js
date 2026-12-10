import assert from 'node:assert/strict';
import test from 'node:test';
import { newBlock } from '../src/data.js';
import { createQuizDraft } from '../src/quiz-draft.js';

test('creating a quiz draft only changes the chosen start menu entry', () => {
  const oldQuiz = newBlock('quiz');
  const entry = { id: 'quiz', label: 'Quiz', target: oldQuiz.id, url: '' };
  const website = { id: 'site', label: 'Website', target: 'url', url: 'https://example.com' };
  const start = { ...newBlock('start'), buttons: [entry, website] };
  const blocks = [start, oldQuiz];
  const input = { title: ' New quiz ', questions: [{ text: ' Question ', options: [' A ', ' B '], correct: 1 }] };

  const added = createQuizDraft(blocks, { ...input, entry: 'new', buttonText: 'New quiz' });
  assert.equal(added.quiz.title, 'New quiz');
  assert.match(added.quiz.success, /с 5\+ депозитами и пополнением от 2000р за текущий или предыдущий месяц/);
  assert.equal(added.quiz.failure, '❌ Квест завершен. Попробуйте еще раз!');
  assert.deepEqual(added.quiz.questions, [{ text: 'Question', options: ['A', 'B'], correct: 1 }]);
  assert.deepEqual(added.blocks[0].buttons.slice(0, 2), [entry, website]);
  assert.equal(added.blocks[0].buttons[2].target, added.quiz.id);

  const replaced = createQuizDraft(blocks, { ...input, entry: 'replace', buttonId: 'quiz' });
  assert.deepEqual(replaced.blocks[0].buttons, [{ ...entry, target: replaced.quiz.id }, website]);
  assert.deepEqual(start.buttons, [entry, website]);
  assert.equal(replaced.blocks[1], oldQuiz);
  assert.equal(createQuizDraft(blocks, { ...input, entry: 'none' }).blocks[0], start);
});
