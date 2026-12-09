import { newBlock, uid } from './data.js';
import { availableBlockPosition, flowNodeHeight, nodeWidth } from './flow-geometry.js';
import { messageError } from './i18n.js';

export function quizStartOptions(blocks, archive = {}) {
  const start = blocks.find(block => block.type === 'start');
  const quizzes = new Map(blocks.filter(block => block.type === 'quiz' && !Object.hasOwn(archive, block.id))
    .map(block => [block.id, block]));
  const entries = (start?.buttons || []).filter(button => !button.url && quizzes.has(button.target))
    .map(button => ({ button, quiz: quizzes.get(button.target) }));
  return { start, entries };
}

export function createQuizDraft(blocks, { title, questions, entry, buttonText, buttonId }, archive) {
  const name = title.trim();
  if (!name) throw messageError('Заповніть назву блоку.');
  const normalized = questions.map(question => ({
    ...question, text: question.text.trim(), options: question.options.map(option => option.trim()),
  }));
  if (!normalized.length || normalized.some(q =>
    !q.text || q.options.length < 2 || q.options.some(option => !option) || !q.options[q.correct])) {
    throw messageError('Заповніть запитання й варіанти відповідей та позначте правильні.');
  }
  if (normalized.some(q => new Set(q.options).size !== q.options.length)) {
    throw messageError('Варіанти відповіді в одному запитанні мають відрізнятися.');
  }

  const { start, entries } = quizStartOptions(blocks, archive);
  const anchor = start || blocks[0];
  const quiz = { ...newBlock('quiz'), title: name, text: '', questions: normalized };
  if (anchor) Object.assign(quiz, availableBlockPosition(blocks, { x: anchor.x + nodeWidth + 52, y: anchor.y }, flowNodeHeight(quiz)));
  if (entry === 'none') return { quiz, blocks: [...blocks, quiz] };
  if (!start) throw messageError('Додайте стартовий блок.');

  let buttons;
  if (entry === 'replace') {
    if (!entries.some(({ button }) => button.id === buttonId)) {
      throw messageError('Оберіть наявну кнопку, яка відкриває квіз.');
    }
    buttons = start.buttons.map(button => button.id === buttonId ? { ...button, target: quiz.id } : button);
  } else {
    const label = buttonText.trim();
    if (!label) throw messageError('Введіть текст кнопки.');
    if (start.buttons.some(button => button.label.trim() === label)) {
      throw messageError('На старті вже є кнопка з таким текстом. Вкажіть інший.');
    }
    buttons = [...start.buttons, { id: uid(), label, target: quiz.id, url: '' }];
  }
  return { quiz, blocks: [...blocks.map(block => block === start ? { ...block, buttons } : block), quiz] };
}
