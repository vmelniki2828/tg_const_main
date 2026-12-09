import { webUrl } from '../../src/domain.js';
import { assets, documentTime, id, key, list, text } from './values.js';

const colors = ['violet', 'blue', 'amber', 'teal', 'pink'];
const titles = { start: 'Старт', message: 'Повідомлення', quiz: 'Квіз', trivia: 'Вікторина' };

function position(value) {
  return Number.isFinite(value) ? value : null;
}

function mapQuestions(block) {
  const source = list(block.questions);
  // Some earlier editors kept the first question on the quiz block itself.
  const questions = source.length ? source : list(block.buttons).length ? [block] : [];
  return questions.map(question => {
    const answers = list(question.buttons);
    return {
      text: text(question.message),
      options: answers.map(option => text(option.text)),
      correct: answers.findIndex(option => option.isCorrect === true),
      assets: assets(question.mediaFiles),
    };
  });
}

function mapButtons(block, transitions) {
  // Legacy quiz blocks mirror the current question's choices in block.buttons.
  if (block.type === 'quiz') return [];
  return list(block.buttons).map((button, index) => {
    const buttonId = id(button.id);
    const url = webUrl(text(button.url));
    return {
      id: buttonId || 'button-' + index,
      label: text(button.text),
      target: url ? 'url' : transitions.get(key(id(block.id), buttonId)) || '',
      url,
    };
  });
}

function mapBlock(block, index, origin, transitions) {
  const blockId = id(block.id);
  const type = blockId === 'start' || block.type === 'start' ? 'start'
    : ['quiz', 'trivia'].includes(block.type) ? block.type : 'message';
  const questions = type === 'quiz' ? mapQuestions(block) : [];
  const message = text(block.message);
  const answer = list(block.correctAnswerVariants).map(text).filter(Boolean).join(', ') || text(block.correctAnswer);
  return {
    id: blockId,
    type,
    title: text(block.name || block.title).trim() || (type === 'start' ? titles.start : titles[type] + ' ' + (index + 1)),
    // The editor stores the first quiz prompt twice. Only show it as a question.
    text: type === 'quiz' && questions[0]?.text === message ? '' : message,
    command: type === 'start' ? 'start' : text(block.command),
    x: position(block.position?.x) === null ? 36 + (index % 3) * 280 : block.position.x - origin.x + 36,
    y: position(block.position?.y) === null ? 36 + Math.floor(index / 3) * 165 : block.position.y - origin.y + 36,
    buttons: mapButtons(block, transitions),
    assets: type === 'quiz' && questions.length && !list(block.questions).length ? [] : assets(block.mediaFiles),
    questions,
    answer,
    success: text(type === 'quiz' ? block.finalSuccessMessage : block.successMessage),
    failure: text(type === 'quiz' ? block.finalFailureMessage : block.failureMessage),
    successTarget: transitions.get(key(blockId, 'trivia_success')) || '',
    returnToStart: type === 'trivia' || block.returnToStartOnComplete === true,
  };
}

function mapScenario(editor) {
  const blocks = list(editor?.blocks).filter(block => id(block?.id));
  const ids = new Set(blocks.map(block => id(block.id)));
  const connections = list(editor?.connections).filter(connection =>
    id(connection?.from?.blockId) && id(connection.from.buttonId) && ids.has(id(connection.to)));
  const transitions = new Map(connections.map(connection =>
    [key(id(connection.from.blockId), id(connection.from.buttonId)), id(connection.to)]));
  const allX = blocks.map(block => position(block.position?.x)).filter(value => value !== null);
  const allY = blocks.map(block => position(block.position?.y)).filter(value => value !== null);
  const origin = { x: allX.length ? Math.min(...allX) : 0, y: allY.length ? Math.min(...allY) : 0 };
  return blocks.map((block, index) => mapBlock(block, index, origin, transitions));
}

export function mapBot(row, index) {
  const botId = id(row.id) || id(row._id);
  const stored = mapScenario(row.editorState);
  const hasStart = stored.some(block => block.type === 'start');
  const start = { id: 'start', type: 'start', title: titles.start, text: '', command: 'start', x: 36, y: 36,
    buttons: [], assets: [], questions: [], answer: '', success: '', failure: '', returnToStart: false };
  const blocks = hasStart ? stored : [start, ...stored];
  const updated = documentTime(row, row.updatedAt, row.createdAt);
  const published = stored.length ? structuredClone(blocks) : [];
  const revision = Number(published.length > 0);
  return {
    id: botId, name: text(row.name).trim() || 'Бот ' + botId,
    handle: text(row.username || row.botUsername || row.handle).trim().replace(/^@/, ''),
    description: text(row.description), demoToken: /^test-\d+$/.test(text(row.token)) ? row.token : 'test-' + (index + 1),
    icon: 'pulse', color: colors[index % colors.length],
    status: row.isActive === true ? 'active' : published.length ? 'paused' : 'draft',
    users: 0, completions: 0, vouchers: 0, updated, blocks, published, revision,
    versions: revision ? [{ revision, blocks: published, when: updated }] : [],
  };
}
