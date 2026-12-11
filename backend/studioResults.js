const { availableQuizVoucher } = require('./quizVoucherStock');

const PAGE_SIZE = 30;
const MAX_QUERY_MS = 5000;

function findInteractiveBlock(bot, id) {
  const archived = bot.studioDraft?.archivedCampaigns;
  return (archived && Object.hasOwn(archived, id) ? archived[id]?.block : undefined) ??
    bot.studioDraft?.blocks?.find(block => block.id === id) ??
    bot.editorState?.blocks?.find(block => String(block.id) === id);
}

function createStudioResults({ Bot, User, QuizStats, TriviaStats, PromoCode }) {
  return async (req, res) => {
    const { id: botId, blockId } = req.params;
    const page = Number(req.query.page ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000) {
      return res.status(400).json({ error: 'Некоректна сторінка результатів.' });
    }
    try {
      const bot = await Bot.findOne({ id: botId }).select('editorState studioDraft').maxTimeMS(MAX_QUERY_MS).lean();
      const block = bot && findInteractiveBlock(bot, blockId);
      if (!block || !['quiz', 'trivia'].includes(block.type)) {
        return res.status(404).json({ error: 'Квіз або вікторину не знайдено.' });
      }
      const trivia = block.type === 'trivia';
      const Stats = trivia ? TriviaStats : QuizStats;
      const scope = { botId, blockId };
      const stockScope = { botId, quizId: blockId };
      const [attempts, successes, available, used, records] = await Promise.all([
        Stats.countDocuments(scope).maxTimeMS(MAX_QUERY_MS),
        Stats.countDocuments({ ...scope, ...(trivia ? { success: true } : { percentage: { $gte: 100 } }) }).maxTimeMS(MAX_QUERY_MS),
        PromoCode.countDocuments({ ...stockScope, ...availableQuizVoucher }).maxTimeMS(MAX_QUERY_MS),
        PromoCode.countDocuments({ ...stockScope, activated: true }).maxTimeMS(MAX_QUERY_MS),
        Stats.find(scope).select('userId completedAt percentage success userAnswer answers promoCode')
          .sort({ completedAt: -1, _id: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).maxTimeMS(MAX_QUERY_MS).lean(),
      ]);
      const people = await User.find({ botId, userId: { $in: records.map(record => record.userId) } })
        .select('userId username firstName lastName').maxTimeMS(MAX_QUERY_MS).lean();
      const byId = new Map(people.map(person => [person.userId, person]));
      const rows = records.map(record => {
        const person = byId.get(record.userId);
        const handle = person?.username ?? '';
        const name = [person?.firstName, person?.lastName].filter(Boolean).join(' ') || handle || String(record.userId);
        return {
          id: String(record._id), name, handle, when: record.completedAt, code: record.promoCode,
          success: trivia ? record.success : record.percentage >= 100,
          score: trivia ? (record.success ? 100 : 0) : record.percentage,
          answers: trivia ? (record.userAnswer ? [{ answer: record.userAnswer, correct: record.success }] : [])
            : (record.answers ?? []).map(answer => ({ index: answer.questionIndex, answer: answer.answer, correct: answer.isCorrect })),
        };
      });
      res.json({ title: block.title || block.name || blockId, attempts, successes, available, used, rows, page, pageSize: PAGE_SIZE });
    } catch (error) {
      console.error('Studio results failed:', error.name);
      res.status(error.code === 50 ? 504 : 503).json({ error: 'Не вдалося завантажити результати.' });
    }
  };
}

module.exports = { createStudioResults, findInteractiveBlock };
