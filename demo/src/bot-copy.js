const resultDefaults = {
  quiz: {
    success: 'Поздравляем! Вы успешно прошли квиз!\nВажно: бонус доступен для игроков с 5+ депозитами и пополнением от 2000р за текущий или предыдущий месяц. Ваучер активен для использования один раз в неделю. Новый период использования начинается каждый понедельник.',
    failure: '❌ Квест завершен. Попробуйте еще раз!',
  },
  trivia: {
    success: 'Отлично! Задание выполнено.',
    failure: 'Попробуй ещё раз.',
  },
};

const previousDefaults = {
  success: new Set(['Чудово! Завдання виконано.', 'Отлично! Задание выполнено.']),
  failure: new Set(['Спробуй ще раз.', 'Попробуй ещё раз.']),
};

export const subscribeForBonus = 'Подпишись на канал, чтобы получить бонус.';

export function resultMessage(type, outcome, value = '') {
  const fallback = resultDefaults[type]?.[outcome];
  if (!fallback) return value;
  const message = typeof value === 'string' ? value.trim() : '';
  if (!message || previousDefaults[outcome].has(message) ||
      (type === 'quiz' && outcome === 'success' && message === '🏆 Поздравляем! Вы успешно прошли квиз!')) {
    return fallback;
  }
  return value;
}

export function withResultMessages(block) {
  if (block.type !== 'quiz' && block.type !== 'trivia') return block;
  const success = resultMessage(block.type, 'success', block.success);
  const failure = resultMessage(block.type, 'failure', block.failure);
  return success === block.success && failure === block.failure ? block : { ...block, success, failure };
}
