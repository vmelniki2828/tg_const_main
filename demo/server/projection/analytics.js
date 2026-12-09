import { sources } from '../../src/data.js';
import { count, documentTime, id, list, profile, text, timestamp } from './values.js';

export function mapPerson(row) {
  const personId = id(row.userId);
  return {
    id: personId,
    botId: id(row.botId),
    ...profile(row, personId),
    source: !text(row.firstSource) || row.firstSource === 'direct' ? sources[0] : row.firstSource,
    joined: documentTime(row, row.firstSourceDate, row.firstSubscribedAt),
    lastSeen: documentTime(row, row.lastActivityTime, row.lastSubscribedAt, row.firstSourceDate),
    loyaltyStartedAt: timestamp(row.loyaltyStartedAt),
    lastUnsubscribedAt: timestamp(row.lastUnsubscribedAt),
    pausedTime: count(row.pausedTime),
    subscribed: row.isSubscribed === true,
    sessions: count(row.totalSessions),
  };
}

function quizAnswers(row, block) {
  return list(row.answers).map((answer, index) => {
    const position = Number.isInteger(answer.questionIndex) ? answer.questionIndex : index;
    return { question: block?.questions[position]?.text || 'Запитання ' + (position + 1),
      answer: text(answer.answer), correct: answer.isCorrect === true };
  });
}

export function mapAttempt(row, { type, person, block, voucher = '' }) {
  const personId = id(row.userId);
  const quiz = type === 'quiz';
  const correct = count(row.correctAnswers);
  const total = count(row.totalQuestions);
  const success = quiz ? total ? correct === total : Number(row.percentage) === 100 : row.success === true;
  return {
    id: id(row._id), botId: id(row.botId), blockId: id(row.blockId), personId, type, success,
    ...(person ? { name: person.name, handle: person.handle } : profile(row, personId)),
    score: quiz ? Math.min(100, count(row.percentage ?? (total ? Math.round(correct / total * 100) : 0))) : success ? 100 : 0,
    duration: count(row.completionTime),
    when: documentTime(row, row.completedAt),
    code: text(row.promoCode) || (success ? voucher : ''),
    answers: quiz ? quizAnswers(row, block) : [{ question: block?.text || 'Вікторина',
      answer: text(row.userAnswer), correct: success }],
  };
}

export function mapPath(row) {
  const botId = id(row.botId);
  const personId = id(row.userId);
  const buttonId = id(row.buttonId);
  const previousBlock = id(row.previousBlockId);
  const type = row.action === 'exit' ? 'click' : previousBlock || buttonId ? 'enter' : 'start';
  if (row.action === 'exit' && !buttonId) return null;
  const eventId = id(row._id);
  return {
    id: eventId, botId, personId, type,
    sessionId: id(row.sessionId) || eventId,
    blockId: id(row.blockId),
    blockTitle: type === 'click' ? '' : text(row.blockName),
    buttonId: type === 'click' ? buttonId : '',
    buttonTitle: type === 'click' ? text(row.buttonText) : '',
    when: documentTime(row, row.timestamp),
  };
}

export function mapDaily(row) {
  return { botId: id(row.botId), when: timestamp(row.date).slice(0, 10),
    active: count(row.activeUsers), starts: count(row.totalCommands ?? row.startCommandUsers),
    clicks: count(row.totalButtonClicks), startUsers: count(row.startCommandUsers),
    clickUsers: count(row.buttonClickUsers) };
}

export function mapPopularBlock(row) {
  return { botId: id(row.botId), id: id(row.blockId), title: text(row.blockName),
    count: count(row.enterCount), people: count(row.uniqueUsers), when: timestamp(row.lastEnteredAt) };
}

export function mapPopularButton(row) {
  return { botId: id(row.botId), id: id(row.buttonId), blockId: id(row.blockId),
    title: text(row.buttonText), count: count(row.clickCount), people: count(row.uniqueUsers), when: timestamp(row.lastClickedAt) };
}
