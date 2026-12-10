import { languages, locale } from './i18n.js';

import { periods } from './loyalty-periods.js';

export { periods };
export const sources = ['Прямий перехід', 'Telegram-канал', 'Instagram', 'Розсилка', 'Партнери'];
export const uid = () => crypto.randomUUID();
const localeFormats = Object.fromEntries(Object.values(languages).map(({ locale: id }) => [id, {
  number: new Intl.NumberFormat(id),
  shortDate: new Intl.DateTimeFormat(id, { day: 'numeric', month: 'short' }),
}]));
export const number = value => localeFormats[locale()].number.format(value);
export function date(value) {
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? localeFormats[locale()].shortDate.format(millis) : '—';
}
export const telegramHandle = value => value ? '@' + value.replace(/^@/, '') : '';
export const day = offset => new Date(Date.now() - offset * 86400000).toISOString();
export const statusLabel = { active: 'Активний', paused: 'Призупинено', draft: 'Чернетка' };
export const blockTypes = { start: 'Старт', message: 'Повідомлення', quiz: 'Квіз', trivia: 'Вікторина' };

const bots = [
  { id: 'pulse', name: 'Pulse Community', handle: 'pulse_club_demo', color: 'violet', icon: 'pulse', status: 'active', users: 12480, completions: 2486, vouchers: 732, updated: day(0), description: 'Привітання, квізи та бонуси для учасників спільноти.' },
  { id: 'orbit', name: 'Orbit Welcome', handle: 'orbit_welcome_demo', color: 'blue', icon: 'orbit', status: 'active', users: 8620, completions: 980, vouchers: 402, updated: day(1), description: 'Знайомство з продуктом і перший бонус.' },
  { id: 'studio', name: 'Studio Quiz', handle: 'studio_quiz_demo', color: 'amber', icon: 'studio', status: 'active', users: 5724, completions: 1842, vouchers: 176, updated: day(1), description: 'Щотижневі квізи та інтерактивні випуски.' },
  { id: 'forma', name: 'Forma Rewards', handle: 'forma_rewards_demo', color: 'teal', icon: 'forma', status: 'paused', users: 3601, completions: 488, vouchers: 521, updated: day(3), description: 'Програма винагород для постійних учасників.' },
  { id: 'north', name: 'North Events', handle: 'north_events_demo', color: 'pink', icon: 'north', status: 'draft', users: 0, completions: 0, vouchers: 0, updated: day(5), description: 'Реєстрація на події та розіграші.' },
];

export function newBlock(type = 'message', position = {}) {
  const content = {
    start: ['Привітання', 'Привіт! Раді бачити тебе. Обери, що цікавить.'],
    message: ['Нове повідомлення', 'Напиши повідомлення для користувача.'],
    quiz: ['Новий квіз', 'Перевір свої знання та отримай бонус.'],
    trivia: ['Нова вікторина', 'Напиши відповідь у чаті.'],
  }[type];
  return {
    id: uid(), type, title: content[0], text: content[1], command: type === 'start' ? 'start' : '',
    buttons: [], media: null, x: position.x ?? 48, y: position.y ?? 48,
    questions: type === 'quiz' ? [{ text: 'Текст запитання', options: ['Правильна відповідь', 'Інша відповідь'], correct: 0 }] : [],
    answer: '', success: 'Чудово! Завдання виконано.', failure: 'Спробуй ще раз.', returnToStart: true,
  };
}

function starter(id, name, full) {
  const start = { ...newBlock('start'), id: id + '-start', title: 'Вітальне повідомлення', text: 'Привіт! Це ' + name + '. Тут можна пройти квіз і забрати винагороду.' };
  if (!full) return [start];
  const welcome = { ...newBlock('message'), id: id + '-welcome', x: 350, y: 54, title: 'Головне меню', text: 'Що хочеш зробити далі?' };
  const quiz = { ...newBlock('quiz'), id: id + '-quiz', x: 650, y: 25, title: 'Квіз тижня', questions: [
    { text: 'Скільки днів має тиждень?', options: ['П’ять', 'Сім', 'Десять'], correct: 1 },
    { text: 'Який колір утворюють синій та жовтий?', options: ['Зелений', 'Червоний', 'Фіолетовий'], correct: 0 },
  ] };
  const trivia = { ...newBlock('trivia'), id: id + '-trivia', x: 650, y: 265, title: 'Слово дня', text: 'Яка столиця України?', answer: 'Київ' };
  const loyalty = { ...newBlock('message'), id: id + '-loyalty', x: 350, y: 300, title: 'Твої винагороди', text: 'Тут з’являються твої винагороди за участь у спільноті.' };
  start.buttons = [{ id: id + '-1', label: 'Відкрити меню', target: welcome.id, url: '' }];
  welcome.buttons = [
    { id: id + '-2', label: 'Пройти квіз', target: quiz.id, url: '' },
    { id: id + '-3', label: 'Відгадати слово', target: trivia.id, url: '' },
    { id: id + '-4', label: 'Мої винагороди', target: loyalty.id, url: '' },
  ];
  loyalty.buttons = [
    { id: id + '-5', label: 'Назад до меню', target: welcome.id, url: '' },
    { id: id + '-6', label: 'Перевірити винагороди', target: 'loyalty', url: '' },
  ];
  return [start, welcome, quiz, trivia, loyalty];
}

export function makeBot(input) {
  const id = uid();
  return { ...input, id, status: 'draft', icon: 'pulse', updated: day(0), users: 0, completions: 0, vouchers: 0,
    blocks: starter(id, input.name, false), published: [], revision: 0 };
}

const labels = ['Софія Коваль', 'Андрій Мельник', 'Ірина Левченко', 'Максим Бойко', 'Олена Ткач', 'Данило Романюк', 'Анна Савчук', 'Марко Шевчук'];
const usernames = ['sofia_k', 'andrii_m', 'iryna_l', 'max_b', 'olena_t', 'danylo_r', 'anna_s', 'marko_sh'];

export function createDemo() {
  const people = bots.flatMap((bot, bi) => bot.users === 0 ? [] : Array.from({ length: 60 }, (_, i) => ({
    id: String(410000 + bi * 100 + i), botId: bot.id, name: labels[i % labels.length],
    handle: usernames[i % labels.length] + (i < 8 ? '' : i), source: sources[(i * 3 + bi) % sources.length],
    joined: day(i % 27), lastSeen: day(i % 9), subscribed: i % 4 !== 0, sessions: i % 11 + 1,
  })));
  return {
    bots: bots.map(bot => {
      const blocks = starter(bot.id, bot.name, bot.status !== 'draft');
      return { ...bot, blocks, published: bot.status === 'draft' ? [] : structuredClone(blocks), revision: bot.status === 'draft' ? 0 : 1 };
    }),
    people,
    attempts: people.filter((_, i) => i % 3 !== 0).map((person, i) => ({
      id: 'attempt-' + i, botId: person.botId, blockId: person.botId + (i % 5 === 0 ? '-trivia' : '-quiz'),
      name: person.name, handle: person.handle, personId: person.id, success: i % 4 !== 0,
      score: i % 4 !== 0 ? 100 : 50, duration: 26 + i % 70, when: day(i % 22), code: '',
    })),
    codes: bots.slice(0, 4).flatMap(bot => Array.from({ length: 36 }, (_, i) => ({
      id: bot.id + '-code-' + i, botId: bot.id, code: bot.id.toUpperCase() + '-' + String(2040 + i),
      scope: i < 10 ? periods[1] : i < 17 ? periods[2] : i < 22 ? periods[0] : i < 32 ? bot.id + '-quiz' : bot.id + '-trivia',
      usedBy: [0, 1, 23, 24].includes(i) ? people.find(p => p.botId === bot.id)?.id || '' : '', when: day(i % 12),
    }))),
    loyalty: Object.fromEntries(bots.map(bot => [bot.id, { enabled: bot.status === 'active', requires: true,
      channel: '@' + bot.id + '_community_demo', missing: 'Підпишись на канал, щоб отримати бонус.',
      rewards: Object.fromEntries(periods.map((period, i) => [period, { enabled: i < 3, message: 'Твоя винагорода готова!' }])) }])),
    giveaways: [
      { id: 'weekly', name: 'Винагороди за тиждень', botId: 'pulse', status: 'draft', when: day(1),
        description: 'Розіграш для учасників спільноти Pulse.', channels: '@pulse_community_demo',
        participants: people.filter(p => p.botId === 'pulse').slice(0, 12).map((p, i) => ({ ...p, weight: 1 + i % 3 })),
        prizes: [{ name: 'Подарунковий сертифікат', count: 1 }, { name: 'Бонусний ваучер', count: 2 }], winners: [], background: null, color: '#3159e8' },
      { id: 'november', name: 'Осінній розіграш Orbit', botId: 'orbit', status: 'published', when: day(9),
        description: 'Фінал осінньої кампанії.', channels: '@orbit_community_demo',
        participants: people.filter(p => p.botId === 'orbit').slice(0, 10).map(p => ({ ...p, weight: 1 })),
        prizes: [{ name: 'Сертифікат', count: 1 }], winners: [{ ...people.find(p => p.botId === 'orbit'), prize: 'Сертифікат' }], background: null, color: '#3159e8' },
    ],
    team: [
      { id: 'owner', name: 'Олександра Коваль', email: 'alex@brandbot.example', role: 'owner', active: true, reset: false },
      { id: 'editor', name: 'Ірина Мельник', email: 'iryna@brandbot.example', role: 'admin', active: true, reset: false },
      { id: 'operator', name: 'Максим Ткач', email: 'max@brandbot.example', role: 'admin', active: false, reset: false },
    ],
    events: [
      { id: 'event-1', title: 'Сценарій Pulse Community опубліковано', detail: 'Конструктор', when: day(0) },
      { id: 'event-2', title: 'Додано ваучери для Orbit Welcome', detail: 'Лояльність', when: day(1) },
      { id: 'event-3', title: 'Завершено осінній розіграш Orbit', detail: 'Розіграші', when: day(2) },
    ],
  };
}

export function importCsv(text, separator) {
  const input = text.replace(/^\uFEFF/, '');
  const [firstLine] = input.split(/[\r\n]/, 1);
  const delimiter = separator ?? ((firstLine.match(/;/g)?.length || 0) > (firstLine.match(/,/g)?.length || 0) ? ';' : ',');
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < input.length; i++) {
    const character = input[i];
    if (character === '"') {
      if (quoted && input[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (character === delimiter && !quoted) {
      row.push(cell.trim());
      cell = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && input[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
    } else cell += character;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export function download(data, fileName, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export async function exportExcel(name, labels, rows) {
  await exportWorkbook(name, [{ name: 'Brandbot', labels, rows }]);
}

export async function exportWorkbook(name, sheets) {
  download(await workbookBuffer(sheets), name + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

export async function workbookBuffer(sheets) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  for (const { name: title, labels, rows } of sheets) {
    const sheet = workbook.addWorksheet(title, { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = labels.map(header => ({ header, width: Math.max(19, header.length + 4) }));
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3159E8' } };
    rows.forEach(row => sheet.addRow(row));
    if (sheet.rowCount > 1) sheet.autoFilter = { from: 'A1', to: { row: sheet.rowCount, column: labels.length } };
  }
  return workbook.xlsx.writeBuffer();
}
