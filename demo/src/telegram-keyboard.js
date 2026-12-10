import { webUrl } from './web-url.js';
import { buildReferralUrl } from './referral-url.js';

export const buttonStyles = {
  '': 'Колір Telegram',
  primary: 'Синій',
  success: 'Зелений',
  danger: 'Червоний',
};

export const buttonActions = {
  transition: 'Дія сценарію',
  url: 'Посилання на сайт',
  web_app: 'Відкрити Mini App',
  copy_text: 'Скопіювати текст',
  login_url: 'Авторизація через Telegram',
  switch_inline_query_current_chat: 'Inline-запит у цьому чаті',
  switch_inline_query: 'Inline-запит в іншому чаті',
  switch_inline_query_chosen_chat: 'Inline-запит у чаті заданого типу',
  disabled: 'Неактивна кнопка',
};

export const chatTypes = {
  allow_user_chats: 'Приватні чати',
  allow_bot_chats: 'Чати з ботами',
  allow_group_chats: 'Групи',
  allow_channel_chats: 'Канали',
};

export const keyboardLabels = {
  inline: 'Під повідомленням (Inline)',
  reply: 'Клавіатура біля поля вводу',
};

export function buttonAction(button) {
  return button.action || (button.target === 'url' ? 'url' : 'transition');
}

export function availableActions(placement) {
  return placement === 'reply' ? ['transition', 'web_app'] : Object.keys(buttonActions);
}

export function buttonPlacement(button, block) {
  const placement = button.placement ?? block.keyboardMode;
  return placement === 'inline' || !availableActions('reply').includes(buttonAction(button)) ? 'inline' : 'reply';
}

export function keyboardColumns(block, placement) {
  const columns = (placement === 'inline' ? block.inlineColumns : block.replyColumns) ?? block.keyboardColumns;
  return Number.isInteger(columns) && columns >= 1 && columns <= 8 ? columns : 2;
}

export function buttonUrl(button) {
  if (buttonAction(button) === 'url' && button.referral) {
    return buildReferralUrl(button.url, button.referral.parameters, button.referral.replace);
  }
  const web = webUrl(button.url);
  if (buttonAction(button) !== 'url') return web.startsWith('https://') ? web : '';
  if (web) return web;
  try {
    const url = new URL(button.url);
    return url.protocol === 'tg:' && url.hostname && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

export function buttonIsConfigured(button, destinations) {
  if (!button.label?.trim() || !Object.hasOwn(buttonStyles, button.style || '')) return false;
  if (button.icon_custom_emoji_id && !/^\d+$/.test(button.icon_custom_emoji_id)) return false;
  switch (buttonAction(button)) {
    case 'transition': return destinations.has(button.target);
    case 'url':
    case 'web_app':
    case 'login_url': return Boolean(buttonUrl(button));
    case 'copy_text': return Boolean(button.value) && [...button.value].length <= 256;
    case 'switch_inline_query_chosen_chat': return Object.keys(chatTypes).some(key => button.chatTypes?.[key]);
    case 'switch_inline_query_current_chat':
    case 'switch_inline_query':
    case 'disabled': return true;
    default: return false;
  }
}
