const mongoose = require('mongoose');
const { isLoyaltyPeriod } = require('./loyaltyPeriods');

const BotSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  name: String,
  username: String,
  token: String,
  isActive: Boolean,
  editorState: Object,
  studioDraft: Object,
  studioRevision: Number,
  studioVersions: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  updatedAt: Date,
  createdAt: { type: Date, default: Date.now }
});

const UserSchema = new mongoose.Schema({
  botId: { type: String, required: true },
  userId: { type: Number, required: true },
  username: String,
  firstName: String,
  lastName: String,
  firstSubscribedAt: Date,
  lastSubscribedAt: Date,
  isSubscribed: Boolean,
  subscriptionHistory: [
    {
      subscribedAt: Date,
      unsubscribedAt: Date
    }
  ],
  // Поля для отслеживания паузы времени подписки
  totalSubscribedTime: { type: Number, default: 0 }, // Общее время подписки в миллисекундах
  lastUnsubscribedAt: Date, // Время последней отписки
  pausedTime: { type: Number, default: 0 }, // Время на паузе в миллисекундах
  // Поля для программы лояльности
  loyaltyStartedAt: Date, // Время начала участия в программе лояльности
  customLoyaltyRewards: { type: Map, of: Boolean },
  loyaltyRewards: {
    '1m': { type: Boolean, default: false },
    '24h': { type: Boolean, default: false },
    '7d': { type: Boolean, default: false },
    '30d': { type: Boolean, default: false },
    '90d': { type: Boolean, default: false },
    '180d': { type: Boolean, default: false },
    '360d': { type: Boolean, default: false }
  },
  // Поля для отслеживания источника трафика
  firstSource: { type: String, default: 'direct' }, // Первый источник (direct, google_ads, facebook и т.д.)
  firstSourceDate: Date, // Дата первого перехода
  sourceDetails: { // Детали первого источника
    type: { type: String, enum: ['deep_link', 'utm', 'referral', 'direct'], default: 'direct' },
    campaign: String, // Название кампании (если есть)
    medium: String, // Канал (если есть)
    content: String // Контент (если есть)
  },
  // Поля для отслеживания активного времени
  sourceActiveTime: { type: Number, default: 0 }, // Общее активное время в миллисекундах (только для firstSource)
  lastActivityTime: Date, // Время последнего действия
  lastActivityAction: { type: String, enum: ['message', 'callback', 'command', null], default: null }, // Тип последнего действия
  sessionStartTime: Date, // Время начала текущей сессии
  totalSessions: { type: Number, default: 0 } // Количество сессий
});

UserSchema.index({ botId: 1, userId: 1 }, { unique: true });
UserSchema.index({ botId: 1, _id: 1 });
UserSchema.index({ botId: 1, isSubscribed: 1, _id: 1 });

const QuizStatsSchema = new mongoose.Schema({
  botId: { type: String, required: true },
  userId: { type: Number, required: true },
  blockId: { type: String, required: true },
  correctAnswers: { type: Number, required: true },
  totalQuestions: { type: Number, required: true },
  percentage: { type: Number, required: true },
  completionTime: { type: Number, required: true },
  answers: [{
    questionIndex: Number,
    answer: String,
    isCorrect: Boolean
  }],
  completedAt: { type: Date, default: Date.now }
});

// Создаем индекс для быстрого поиска
QuizStatsSchema.index({ botId: 1, userId: 1, blockId: 1 }, { unique: true });

const TriviaStatsSchema = new mongoose.Schema({
  botId: { type: String, required: true },
  userId: { type: Number, required: true },
  blockId: { type: String, required: true },
  success: { type: Boolean, required: true },
  userAnswer: { type: String, default: '' },
  promoCode: { type: String, default: '' }, // выданный ваучер при успехе
  completedAt: { type: Date, default: Date.now }
});
TriviaStatsSchema.index({ botId: 1, blockId: 1 });

const PromoCodeSchema = new mongoose.Schema({
  botId: { type: String, required: true },
  code: { type: String, required: true },
  quizId: String,
  activated: { type: Boolean, default: false },
  activatedBy: Number,
  activatedAt: Date,
  allocationKey: String
});

PromoCodeSchema.index({ allocationKey: 1 }, { unique: true, sparse: true });
PromoCodeSchema.index({ botId: 1, quizId: 1, activated: 1, _id: 1 });
PromoCodeSchema.index({ botId: 1, quizId: 1, activatedBy: 1, activated: 1 });
PromoCodeSchema.index({ activatedAt: 1 }, { partialFilterExpression: { activated: true } });

const LoyaltySchema = new mongoose.Schema({
  botId: { type: String, required: true },
  userId: { type: Number, required: true },
  identityKey: String,
  customRewards: { type: Map, of: Boolean },
  rewards: {
    '1m': { type: Boolean, default: false },
    '24h': { type: Boolean, default: false },
    '7d': { type: Boolean, default: false },
    '30d': { type: Boolean, default: false },
    '90d': { type: Boolean, default: false },
    '180d': { type: Boolean, default: false },
    '360d': { type: Boolean, default: false }
  }
});

LoyaltySchema.index({ botId: 1, userId: 1 }, { unique: true });
LoyaltySchema.index({ identityKey: 1 }, { unique: true, sparse: true });

// Схема для конфигурации программы лояльности
const loyaltyPeriodSettingsSchema = new mongoose.Schema({
  name: String,
  duration: { amount: Number, unit: String },
  enabled: Boolean,
  message: String
}, { _id: false });

const LoyaltyConfigSchema = new mongoose.Schema({
  botId: { type: String, required: true, unique: true },
  isEnabled: { type: Boolean, default: false },
  autoCheck: { type: Boolean, default: true },
  periodSettings: { type: Map, of: loyaltyPeriodSettingsSchema },
  // Настройки канала для проверки подписки
  channelSettings: {
    isRequired: { type: Boolean, default: false }, // Требуется ли подписка на канал
    channelId: { type: String, default: '' }, // ID канала (например: @channel_username или -1001234567890)
    channelUsername: { type: String, default: '' }, // Username канала (например: @channel_username)
    channelTitle: { type: String, default: '' }, // Название канала
    notSubscribedMessage: { type: String, default: 'Для участия в программе лояльности необходимо подписаться на наш канал!' }
  },
  messages: {
    '1m': {
      enabled: { type: Boolean, default: false },
      message: { type: String, default: '' }
    },
    '24h': {
      enabled: { type: Boolean, default: false },
      message: { type: String, default: '' }
    },
    '7d': {
      enabled: { type: Boolean, default: false },
      message: { type: String, default: '' }
    },
    '30d': {
      enabled: { type: Boolean, default: false },
      message: { type: String, default: '' }
    },
    '90d': {
      enabled: { type: Boolean, default: false },
      message: { type: String, default: '' }
    },
    '180d': {
      enabled: { type: Boolean, default: false },
      message: { type: String, default: '' }
    },
    '360d': {
      enabled: { type: Boolean, default: false },
      message: { type: String, default: '' }
    }
  },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Схема для промокодов программы лояльности
const LoyaltyPromoCodeSchema = new mongoose.Schema({
  botId: { type: String, required: true },
  period: { type: String, required: true, validate: isLoyaltyPeriod },
  code: { type: String, required: true },
  activated: { type: Boolean, default: false },
  activatedBy: Number,
  activatedAt: Date,
  allocationKey: String,
  createdAt: { type: Date, default: Date.now }
});

// Индекс для быстрого поиска доступных промокодов
LoyaltyPromoCodeSchema.index({ botId: 1, period: 1, activated: 1 });
LoyaltyPromoCodeSchema.index({ allocationKey: 1 }, { unique: true, sparse: true });
LoyaltyPromoCodeSchema.index({ botId: 1, activatedBy: 1, period: 1, activated: 1 });
LoyaltyPromoCodeSchema.index({ botId: 1, activated: 1, activatedAt: 1, activatedBy: 1 });
LoyaltyPromoCodeSchema.index({ activatedAt: 1 }, { partialFilterExpression: { activated: true } });

const LoyaltyCheckJobSchema = new mongoose.Schema({
  botId: { type: String, required: true },
  status: { type: String, required: true },
  period: String,
  total: { type: Number, default: 0 },
  checked: { type: Number, default: 0 },
  processed: { type: Number, default: 0 },
  issued: { type: Number, default: 0 },
  alreadyIssued: { type: Number, default: 0 },
  noStock: { type: Number, default: 0 },
  errorCount: { type: Number, default: 0 },
  skipped: { type: mongoose.Schema.Types.Mixed, default: {} },
  currentUser: Number,
  error: String,
  cancelRequested: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
  finishedAt: Date
});
LoyaltyCheckJobSchema.index({ botId: 1 }, { unique: true, partialFilterExpression: { status: 'running' } });
LoyaltyCheckJobSchema.index({ botId: 1, createdAt: -1 });

// Индекс для уникальности промокода в рамках периода (разрешаем дублирование между периодами)
LoyaltyPromoCodeSchema.index({ botId: 1, period: 1, code: 1 }, { unique: true });

// Схема для ежедневной статистики активности
const DailyActivityStatsSchema = new mongoose.Schema({
  botId: { type: String, required: true },
  date: { type: Date, required: true }, // Дата (начало дня в UTC)
  activeUsers: { type: Number, default: 0 }, // Количество активных пользователей за день
  startCommandUsers: { type: Number, default: 0 }, // Количество пользователей нажавших /start
  buttonClickUsers: { type: Number, default: 0 }, // Количество пользователей нажавших хоть 1 кнопку
  totalButtonClicks: { type: Number, default: 0 }, // Общее количество нажатий кнопок
  totalCommands: { type: Number, default: 0 }, // Общее количество команд
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Схема для отслеживания уникальных пользователей за день (для подсчета уникальных)
const DailyUserActivitySchema = new mongoose.Schema({
  botId: { type: String, required: true },
  date: { type: Date, required: true },
  userId: { type: Number, required: true },
  hasStarted: { type: Boolean, default: false }, // Нажал /start
  hasClickedButton: { type: Boolean, default: false }, // Нажал кнопку
  lastActivityAt: { type: Date, default: Date.now }
});

// Уникальный индекс для botId + date + userId
DailyUserActivitySchema.index({ botId: 1, date: 1, userId: 1 }, { unique: true });
DailyUserActivitySchema.index({ botId: 1, date: -1 });
DailyUserActivitySchema.index({ date: 1, botId: 1, userId: 1 });

// Уникальный индекс для botId + date
DailyActivityStatsSchema.index({ botId: 1, date: 1 }, { unique: true });
DailyActivityStatsSchema.index({ botId: 1, date: -1 }); // Для сортировки

// Схема для статистики по блокам
const BlockStatsSchema = new mongoose.Schema({
  botId: { type: String, required: true },
  blockId: { type: String, required: true },
  blockName: String, // Название блока (для удобства)
  enterCount: { type: Number, default: 0 }, // Количество входов в блок
  uniqueUsers: { type: Number, default: 0 }, // Количество уникальных пользователей (обновляется периодически)
  lastEnteredAt: Date, // Последний вход
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Уникальный индекс для botId + blockId
BlockStatsSchema.index({ botId: 1, blockId: 1 }, { unique: true });
BlockStatsSchema.index({ botId: 1, enterCount: -1 }); // Для сортировки по популярности

// Схема для статистики по кнопкам
const ButtonStatsSchema = new mongoose.Schema({
  botId: { type: String, required: true },
  blockId: { type: String, required: true },
  buttonId: { type: String, required: true },
  buttonText: String, // Текст кнопки (для удобства)
  clickCount: { type: Number, default: 0 }, // Количество нажатий
  uniqueUsers: { type: Number, default: 0 }, // Количество уникальных пользователей (обновляется периодически)
  lastClickedAt: Date, // Последнее нажатие
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Уникальный индекс для botId + blockId + buttonId
ButtonStatsSchema.index({ botId: 1, blockId: 1, buttonId: 1 }, { unique: true });
ButtonStatsSchema.index({ botId: 1, clickCount: -1 }); // Для сортировки по популярности

// Схема для хранения индивидуальных маршрутов пользователей
const UserNavigationPathSchema = new mongoose.Schema({
  botId: { type: String, required: true },
  userId: { type: Number, required: true },
  blockId: { type: String, required: true }, // ID блока
  blockName: String, // Название блока (для удобства)
  action: { type: String, enum: ['enter', 'exit'], default: 'enter' }, // Вход или выход
  buttonId: String, // ID кнопки, по которой был переход (если есть)
  buttonText: String, // Текст кнопки (для удобства)
  previousBlockId: String, // Предыдущий блок (откуда пришел)
  timestamp: { type: Date, default: Date.now }, // Время события
  sessionId: String // ID сессии для группировки событий в рамках одной сессии
});

// Индексы для быстрого поиска
UserNavigationPathSchema.index({ botId: 1, userId: 1, timestamp: -1 }); // Для получения маршрута пользователя
UserNavigationPathSchema.index({ botId: 1, userId: 1, sessionId: 1 }); // Для группировки по сессиям
UserNavigationPathSchema.index({ botId: 1, timestamp: 1, userId: 1, sessionId: 1 });

// Схема для розыгрышей
const GiveawaySchema = new mongoose.Schema({
  botId: { type: String, required: true },
  name: { type: String, required: true, default: 'Розыгрыш' },
  participants: [{
    userId: { type: Number, required: true },
    username: String,
    firstName: String,
    lastName: String,
    project: String, // Проект из CSV
    weight: { type: Number, default: 1 } // Вес для вероятности (чем выше, тем больше шанс)
  }],
  prizes: [{
    placeStart: { type: Number, required: true }, // Начало диапазона мест (например, 1)
    placeEnd: { type: Number, required: true }, // Конец диапазона мест (например, 1 для одного места, или 10 для диапазона 1-10)
    name: { type: String, required: true }, // "Приз 1", "Приз 2" и т.д.
    prizeImage: { type: String, default: null }, // Путь к изображению приза
    // Для одного места (placeStart === placeEnd) - один winner
    winner: {
      userId: Number,
      username: String,
      firstName: String,
      lastName: String,
      project: String
    },
    // Для диапазона мест (placeStart < placeEnd) - массив winners
    winners: [{
      userId: Number,
      username: String,
      firstName: String,
      lastName: String,
      project: String
    }]
  }],
  description: { type: String, default: '' }, // Текст про розыгрыш
  status: { type: String, enum: ['draft', 'completed'], default: 'draft' },
  selectedChannels: [{ type: String }], // ID каналов для отправки результатов
  publicationResults: [{
    _id: false,
    channelId: String,
    success: Boolean,
    withVideo: Boolean,
    when: Date,
  }],
  backgroundImage: { type: String, default: null }, // Путь к фоновому изображению
  colorPalette: {
    backgroundColor: { type: String, default: '#1a1a2e' }, // Основной цвет фона
    winnerColor: { type: String, default: '#ffd700' }, // Цвет победителя (фон, рамка, указатели)
    winnerTextColor: { type: String, default: '#000000' }, // Цвет текста победителя
    participantColor: { type: String, default: '#ffffff' }, // Цвет текста участников
    cardColor: { type: String, default: '#667eea' } // Цвет карточки победителя
  },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Индексы для розыгрышей
GiveawaySchema.index({ botId: 1, createdAt: -1 });
GiveawaySchema.index({ botId: 1, status: 1 });

module.exports = {
  LoyaltyCheckJob: mongoose.model('LoyaltyCheckJob', LoyaltyCheckJobSchema),
  Bot: mongoose.model('Bot', BotSchema),
  User: mongoose.model('User', UserSchema),
  QuizStats: mongoose.model('QuizStats', QuizStatsSchema),
  TriviaStats: mongoose.model('TriviaStats', TriviaStatsSchema),
  PromoCode: mongoose.model('PromoCode', PromoCodeSchema),
  Loyalty: mongoose.model('Loyalty', LoyaltySchema),
  LoyaltyConfig: mongoose.model('LoyaltyConfig', LoyaltyConfigSchema),
  LoyaltyPromoCode: mongoose.model('LoyaltyPromoCode', LoyaltyPromoCodeSchema),
  DailyActivityStats: mongoose.model('DailyActivityStats', DailyActivityStatsSchema),
  DailyUserActivity: mongoose.model('DailyUserActivity', DailyUserActivitySchema),
  BlockStats: mongoose.model('BlockStats', BlockStatsSchema),
  ButtonStats: mongoose.model('ButtonStats', ButtonStatsSchema),
  UserNavigationPath: mongoose.model('UserNavigationPath', UserNavigationPathSchema),
  Giveaway: mongoose.model('Giveaway', GiveawaySchema)
};
