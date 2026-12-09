import { sources } from './data.js';
import { loyaltyPeriods, periodName } from './loyalty-periods.js';
import { messageError, t } from './i18n.js';
import { buttonIsConfigured } from './telegram-keyboard.js';
import { activeScenario, archivedCampaign, canArchiveBlock } from './campaign-archive.js';
import { reachableScenario } from './flow-links.js';
export { webUrl } from './web-url.js';

export const AUTO_CHECK_INTERVAL = 60000;
const stamp = now => new Date(now).toISOString();
const personKey = (botId, personId) => botId + '/' + personId;
export const loyaltyTarget = 'loyalty';

export function migrateDemo(state) {
  if (state.schemaVersion === 2) return state;
  const bots = state.bots.map(bot => ({
    ...bot, demoToken: bot.demoToken || '', versions: bot.revision
      ? [{ revision: bot.revision, blocks: bot.published, when: bot.updated }] : [],
  }));
  const activity = state.people.flatMap((person, i) => {
    const bot = bots.find(item => item.id === person.botId);
    const blocks = bot?.published?.length ? bot.published : bot?.blocks || [];
    if (!blocks.length) return [];
    const start = blocks.find(block => block.type === 'start') || blocks[0];
    const menuButton = start.buttons.find(button => blocks.some(block => block.id === button.target));
    const menu = blocks.find(block => block.id === menuButton?.target);
    const button = menu?.buttons[i % menu.buttons.length];
    const destination = blocks.find(block => block.id === button?.target);
    const steps = [{ type: 'start', blockId: start.id }];
    if (menu) steps.push({ type: 'click', blockId: start.id, buttonId: menuButton.id }, { type: 'enter', blockId: menu.id });
    if (destination) steps.push({ type: 'click', blockId: menu.id, buttonId: button.id }, { type: 'enter', blockId: destination.id });
    return steps.map((event, step) => ({
      ...event, id: 'seed-' + i + '-' + step, botId: person.botId, personId: person.id,
      sessionId: 'seed-' + i, when: stamp(Date.parse(person.lastSeen) - (steps.length - step - 1) * 18000),
    }));
  });
  return {
    ...state, schemaVersion: 2, bots, activity, checks: {}, outbox: [],
    loyalty: Object.fromEntries(Object.entries(state.loyalty).map(([id, config]) => [
      id, { ...config, auto: false, channelTitle: '', nextCheckAt: 0 },
    ])),
    giveaways: state.giveaways.map(item => {
      let nextPlace = 1;
      const prizes = item.prizes.map((prize, i) => {
        const from = prize.from || nextPlace;
        const to = prize.to || from + (prize.count || 1) - 1;
        nextPlace = to + 1;
        return { ...prize, id: prize.id || item.id + '-prize-' + i, from, to };
      });
      return { ...item, prizes, textColor: '#ffffff', winnerColor: '#a4f5d6',
        winners: item.winners.map((winner, i) => ({ ...winner, place: winner.place || i + 1 })) };
    }),
  };
}

export function newJob(state, botId, scope, mode, now, id) {
  const config = state.loyalty[botId];
  if (!config?.enabled || state.checks[botId]?.state === 'running') return state;
  const eligible = loyaltyPeriods(config).filter(period => period.enabled && (!scope || period.id === scope));
  if (!eligible.length) return state;
  const selected = eligible.map(period => period.id);
  const thresholds = Object.fromEntries(eligible.map(period => [period.id, period.threshold]));
  const queue = state.people.filter(p => p.botId === botId).map(p => p.id);
  const job = {
    id, mode, selected, thresholds, queue, state: 'running', total: queue.length, checked: 0,
    issued: 0, already: 0, skipped: 0, empty: 0, startedAt: stamp(now),
  };
  return {
    ...state, checks: { ...state.checks, [botId]: job },
    loyalty: { ...state.loyalty, [botId]: { ...config, nextCheckAt: now + AUTO_CHECK_INTERVAL } },
  };
}

export function cancelJob(state, botId, now) {
  const job = state.checks[botId];
  if (job?.state !== 'running') return state;
  return { ...state, checks: { ...state.checks, [botId]: { ...job, state: 'cancelled', finishedAt: stamp(now) } } };
}

export function advanceJobs(state, now, batchSize = 12) {
  let next = state;
  for (const [botId, config] of Object.entries(state.loyalty)) {
    const bot = state.bots.find(item => item.id === botId);
    if (bot?.status === 'active' && config.enabled && config.auto && config.nextCheckAt <= now) {
      next = newJob(next, botId, null, 'auto', now, 'auto-' + botId + '-' + now);
    }
  }
  const running = Object.entries(next.checks).filter(([, job]) => job.state === 'running');
  if (!running.length) return next;

  const people = new Map(next.people.map(p => [personKey(p.botId, p.id), p]));
  const allocations = new Map();
  const pools = new Map();
  const assigned = new Set();
  for (const code of next.codes) {
    const pool = code.botId + '/' + code.scope;
    if (code.usedBy) assigned.add(pool + '/' + code.usedBy);
    else {
      if (!pools.has(pool)) pools.set(pool, []);
      pools.get(pool).push(code);
    }
  }
  const checks = { ...next.checks };
  const issuedByBot = new Map();
  const when = stamp(now);
  for (const [botId, previous] of running) {
    const config = next.loyalty[botId];
    if (!config?.enabled) {
      checks[botId] = { ...previous, state: 'cancelled', finishedAt: when };
      continue;
    }
    const job = { ...previous };
    const activePeriods = loyaltyPeriods(config).filter(period => period.enabled && job.selected.includes(period.id));
    const pending = job.queue.slice(job.checked, job.checked + batchSize);
    for (const personId of pending) {
      job.checked++;
      const person = people.get(personKey(botId, personId));
      const membershipStart = Date.parse(person?.loyaltyStartedAt || person?.joined);
      const pausedAt = person?.subscribed ? NaN : Date.parse(person?.lastUnsubscribedAt);
      const membershipEnd = Number.isFinite(pausedAt) ? pausedAt : now;
      const membershipTime = membershipEnd - membershipStart - Math.max(0, Number(person?.pausedTime) || 0);
      const due = activePeriods.filter(period => membershipTime >= (job.thresholds?.[period.id] ?? period.threshold));
      if (!person || (config.requires && !person.subscribed) || !due.length) {
        job.skipped++;
        continue;
      }
      for (const { id } of due) {
        const pool = botId + '/' + id;
        const key = pool + '/' + personId;
        if (assigned.has(key)) { job.already++; continue; }
        const code = pools.get(pool)?.pop();
        if (!code) { job.empty++; continue; }
        allocations.set(code.id, { ...code, usedBy: personId, when, issuedLocally: true });
        assigned.add(key);
        job.issued++;
        issuedByBot.set(botId, (issuedByBot.get(botId) || 0) + 1);
      }
    }
    if (job.checked >= job.total) Object.assign(job, { state: 'done', finishedAt: when });
    checks[botId] = job;
  }
  return {
    ...next, checks,
    codes: allocations.size ? next.codes.map(code => allocations.get(code.id) || code) : next.codes,
    bots: issuedByBot.size ? next.bots.map(bot => issuedByBot.has(bot.id)
      ? { ...bot, vouchers: bot.vouchers + issuedByBot.get(bot.id) } : bot) : next.bots,
  };
}

export function logChat(state, { botId, actor, sessionId, events, source, now }) {
  const id = 'demo-tester-' + actor.id;
  const seen = state.people.some(person => person.botId === botId && person.id === id);
  const when = stamp(now);
  const newPerson = { id, botId, name: actor.name, handle: 'demo_tester', source: source || sources[0],
    joined: when, lastSeen: when, subscribed: true, sessions: 1 };
  const people = seen ? state.people.map(person => person.botId === botId && person.id === id
    ? { ...person, lastSeen: when, sessions: person.sessions + Number(events.some(event => event.type === 'start')) } : person)
    : [...state.people, newPerson];
  return { ...state, people, activity: [...state.activity, ...events.map((event, index) => ({
    ...event, id: sessionId + '-' + (state.activity.length + index), botId, personId: id, sessionId, when, source,
  }))] };
}

export function recordAttempt(state, { botId, actor, block, success, score, answers, elapsedMs, id, now }) {
  const personId = 'demo-tester-' + actor.id;
  const when = stamp(now);
  const stock = state.codes.filter(item => item.botId === botId && item.scope === block.id);
  const prior = success && stock.find(item => item.usedBy === personId);
  const available = success && !prior && stock.find(item => !item.usedBy);
  const code = prior?.code || available?.code || '';
  const attempt = { id, botId, blockId: block.id, success, score, personId, answers, when, code,
    name: actor.name, handle: 'demo_tester', duration: Math.round(elapsedMs / 1000) };
  return { code, state: {
    ...state, attempts: [attempt, ...state.attempts],
    codes: available ? state.codes.map(item => item.id === available.id ? { ...item, usedBy: personId, when, issuedLocally: true } : item) : state.codes,
  } };
}

export function removeDraftBlocks(bot, ids, { keepButtons = false } = {}) {
  const selected = new Set(ids);
  const removed = new Set(bot.blocks.filter(block => selected.has(block.id) && canArchiveBlock(block) &&
    !archivedCampaign(bot, block.id)).map(block => block.id));
  if (!removed.size) return bot;
  const blocks = bot.blocks.filter(block => !removed.has(block.id)).map(block => {
    const buttons = keepButtons
      ? block.buttons.map(button => removed.has(button.target) ? { ...button, target: '' } : button)
      : block.buttons.filter(button => !removed.has(button.target));
    return { ...block, buttons, successTarget: removed.has(block.successTarget) ? '' : block.successTarget };
  });
  return { ...bot, blocks };
}

function blockValidationError(block, message) {
  return Object.assign(messageError(message, { title: block.title }), { blockId: block.id });
}

export function publishScenario(bot, now, activate = false) {
  const blocks = reachableScenario(activeScenario(bot.blocks, bot.archivedCampaigns), bot.handle);
  const destinations = new Set(blocks.map(block => block.id)).add(loyaltyTarget);
  const commands = new Set(['start', loyaltyTarget]);
  if (!blocks.some(block => block.type === 'start')) throw Error('Додайте стартовий блок.');
  for (const block of blocks) {
    if (!block.title.trim()) throw blockValidationError(block, 'Заповніть назву блоку.');
    if (block.type !== 'start' && block.command.trim()) {
      const command = block.command.trim().replace(/^\//, '').toLowerCase();
      if (!/^[a-z0-9_]{1,32}$/.test(command) || commands.has(command)) {
        throw blockValidationError(block, 'Вкажіть унікальну команду в блоці «{title}».');
      }
      commands.add(command);
    }
    if (block.type === 'quiz' && (!block.questions.length || block.questions.some(q =>
      !q.text.trim() || q.options.length < 2 || q.options.some(option => !option.trim()) || !q.options[q.correct]))) {
      throw blockValidationError(block, 'Заповніть запитання та варіанти відповідей у квізі «{title}».');
    }
    if (block.type === 'trivia' && !block.answer.split(',').some(answer => answer.trim())) {
      throw blockValidationError(block, 'Додайте відповідь до вікторини «{title}».');
    }
    if (['quiz', 'trivia'].includes(block.type) && block.successTarget && !destinations.has(block.successTarget)) {
      throw blockValidationError(block, 'Оберіть перехід після успішної відповіді в блоці «{title}».');
    }
    for (const button of block.buttons) {
      if (!buttonIsConfigured(button, destinations)) {
        throw blockValidationError(block, 'Заповніть текст і дію кнопки в блоці «{title}».');
      }
    }
  }
  const revision = bot.revision + 1;
  const published = structuredClone(blocks);
  return { published, revision, versions: [...(bot.versions || []), { revision, blocks: published, when: stamp(now) }],
    status: activate || bot.status === 'draft' ? 'active' : bot.status };
}

export function startTarget(value, blocks) {
  const [source, id] = value.trim().includes(':') ? value.trim().split(':', 2)
    : value.trim() === loyaltyTarget || blocks.some(block => block.id === value.trim()) ? ['', value.trim()] : [value.trim(), ''];
  return {
    block: blocks.find(block => block.id === id) || blocks.find(block => block.type === 'start'),
    source: source || sources[0], loyalty: id === loyaltyTarget,
  };
}

export function chatRewards(state, botId, personId) {
  const config = state.loyalty[botId];
  if (!config?.enabled) return t('Програму лояльності вимкнено.');
  const person = state.people.find(p => p.botId === botId && p.id === personId);
  if (config.requires && person?.subscribed === false) return [config.missing, config.channelTitle || config.channel].filter(Boolean).join('\n');
  const personal = state.codes.filter(code => code.botId === botId && code.usedBy === personId);
  return loyaltyPeriods(config).filter(period => period.enabled).map(period => {
    const code = personal.find(item => item.scope === period.id);
    return periodName(period) + ' · ' + (code ? period.message + ' ' + code.code : t('Ваучер ще не видано'));
  }).join('\n') || t('Наразі доступних винагород немає.');
}

export function prizeSlots(prizes) {
  const places = new Set();
  return prizes.flatMap(prize => {
    const first = Number(prize.from), last = Number(prize.to);
    if (!prize.name.trim() || !Number.isInteger(first) || !Number.isInteger(last) ||
      first < 1 || last < first || last > 100) throw Error('Вкажіть назву та діапазон місць від 1 до 100.');
    return Array.from({ length: last - first + 1 }, (_, i) => {
      const place = first + i;
      if (places.has(place)) throw messageError('Місце {place} вказано у кількох призах.', { place });
      places.add(place);
      return { place, prize: prize.name, media: prize.media };
    });
  }).sort((a, b) => a.place - b.place);
}

export function setWinner(giveaway, place, id) {
  const slot = prizeSlots(giveaway.prizes).find(item => item.place === place);
  const person = giveaway.participants.find(item => item.id === id);
  if (!slot || (id && !person)) throw Error('Учасник або місце недоступні.');
  const winners = giveaway.winners.filter(item => item.place !== place);
  if (person && winners.some(item => item.id === id)) throw Error('Цей учасник уже має приз.');
  return person ? [...winners, { ...person, ...slot }].sort((a, b) => a.place - b.place) : winners;
}

export function fillWinners(giveaway, keep, random = Math.random) {
  const slots = prizeSlots(giveaway.prizes);
  const winners = keep ? [...giveaway.winners] : [];
  const pool = [...new Map(giveaway.participants.map(person => [person.id, person])).values()]
    .filter(person => !winners.some(winner => winner.id === person.id));
  const empty = slots.filter(slot => !winners.some(winner => winner.place === slot.place));
  if (!slots.length || pool.length < empty.length) throw Error('Для вибраних місць бракує учасників.');
  for (const slot of empty) {
    const weight = person => Math.max(1, Number(person.weight) || 1);
    let ticket = random() * pool.reduce((sum, person) => sum + weight(person), 0);
    const index = pool.findIndex(person => (ticket -= weight(person)) < 0);
    winners.push({ ...pool.splice(index < 0 ? pool.length - 1 : index, 1)[0], ...slot });
  }
  return winners.sort((a, b) => a.place - b.place);
}
