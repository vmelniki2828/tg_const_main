import { buttonAction, buttonUrl } from './telegram-keyboard.js';
import { messageLinks } from './message-format.js';

export function flowLinks(block) {
  const buttons = block.buttons || [];
  return block.successTarget && ['quiz', 'trivia'].includes(block.type)
    ? [...buttons, { id: 'success', label: 'Після успіху', onSuccess: true, target: block.successTarget }] : buttons;
}

export function transitionTarget(button) {
  if (!button.url && buttonAction(button) === 'transition') return button.target;
}

function telegramStartTarget(address, botHandle) {
  if (!address) return undefined;
  const url = new URL(address);
  const handle = url.hostname === 't.me' ? url.pathname.replace(/^\/|\/$/g, '')
    : url.protocol === 'tg:' && url.hostname === 'resolve' ? url.searchParams.get('domain') : '';
  if (handle?.toLowerCase() !== botHandle) return undefined;
  const start = url.searchParams.get('start')?.trim();
  return start?.includes(':') ? start.split(':', 2)[1].trim() : start;
}

function blockMessageLinks(block) {
  const urls = messageLinks(block.text, block.textFormatted);
  if (block.type === 'quiz') {
    for (const question of block.questions ?? []) urls.push(...messageLinks(question.text, question.formatted));
  }
  if (['quiz', 'trivia'].includes(block.type)) {
    urls.push(...messageLinks(block.success, block.successFormatted), ...messageLinks(block.failure, block.failureFormatted));
  }
  return urls;
}

export function reachableScenario(blocks, handle = '') {
  const byId = new Map(blocks.map(block => [block.id, block]));
  const botHandle = handle?.replace(/^@/, '').toLowerCase();
  const visited = new Set(blocks.filter(block => block.type === 'start' || block.command?.trim() || block.directEntry)
    .map(block => block.id));
  for (const id of visited) {
    const block = byId.get(id);
    for (const link of flowLinks(block)) {
      const action = buttonAction(link);
      const directLink = botHandle && action === 'url' ? telegramStartTarget(buttonUrl(link), botHandle) : undefined;
      const target = transitionTarget(link) ?? directLink;
      if (byId.has(target)) visited.add(target);
    }
    if (botHandle) {
      for (const url of blockMessageLinks(block)) {
        const target = telegramStartTarget(url, botHandle);
        if (byId.has(target)) visited.add(target);
      }
    }
  }
  return blocks.filter(block => visited.has(block.id));
}

export function connectedGroups(blocks) {
  const related = new Map(blocks.map(block => [block.id, new Set()]));
  for (const block of blocks) {
    for (const button of flowLinks(block)) {
      const target = transitionTarget(button);
      if (!related.has(target)) continue;
      related.get(block.id).add(target);
      related.get(target).add(block.id);
    }
  }

  const seen = new Set();
  const groups = [];
  const ordered = [...blocks.filter(block => block.type === 'start'), ...blocks.filter(block => block.type !== 'start')];
  for (const block of ordered) {
    if (seen.has(block.id)) continue;
    const group = [block.id];
    seen.add(block.id);
    for (const id of group) {
      for (const next of related.get(id)) {
        if (seen.has(next)) continue;
        seen.add(next);
        group.push(next);
      }
    }
    groups.push(group);
  }
  return groups;
}
