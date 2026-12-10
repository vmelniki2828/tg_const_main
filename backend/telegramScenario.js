const { createHash } = require('node:crypto');
const { existsSync } = require('node:fs');
const { basename, join } = require('node:path');

const htmlMode = { parse_mode: 'HTML' };
const formattingTags = { bold: 'b', italic: 'i', underline: 'u', strike: 's' };
const systemLabels = {
  back: '⬅️ Назад', loyalty: '🎁 СИСТЕМА ЛОЯЛЬНОСТИ', continue: 'Продолжить', start: 'На старт',
};
const previousLabels = { loyalty: '🎁 СИСТЕМА ЛОЯЛЬНОСТІ', continue: 'Продовжити' };
const previousOutcomes = new Map([
  ['Чудово! Завдання виконано.', 'Отлично! Задание выполнено.'],
  ['Спробуй ще раз.', 'Попробуй ещё раз.'],
]);

function isSystemLabel(type, text) {
  return text === systemLabels[type] || (Object.hasOwn(previousLabels, type) && text === previousLabels[type]);
}

function russianOutcome(value) {
  return previousOutcomes.get(value) ?? value;
}

function escapeTelegramHtml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function htmlLink(label, url) {
  const href = escapeTelegramHtml(url).replace(/"/g, '&quot;');
  return '<a href="' + href + '">' + escapeTelegramHtml(label) + '</a>';
}

function formatLegacyMessage(value) {
  const text = String(value ?? '');
  let html = '';
  let offset = 0;
  for (const match of text.matchAll(/\[([^\]]*)\]\(([^)]+)\)/g)) {
    html += escapeTelegramHtml(text.slice(offset, match.index));
    try {
      const address = match[2].trim();
      const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(address) ? address : 'https://' + address);
      html += ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
        ? htmlLink(match[1], url.href) : escapeTelegramHtml(match[0]);
    } catch {
      html += escapeTelegramHtml(match[0]);
    }
    offset = match.index + match[0].length;
  }
  return html + escapeTelegramHtml(text.slice(offset));
}

function formatStudioMessage(text, formatted, messageParts) {
  function render(value, parseFormatting, tags = []) {
    return messageParts(value, parseFormatting).map(part => {
      if (part.type === 'code') return '<code>' + escapeTelegramHtml(part.text) + '</code>';
      const tag = formattingTags[part.type];
      if (tag) return render(part.text, true, tags.includes(tag) ? tags : [...tags, tag]);
      const html = part.type === 'link' ? htmlLink(part.text, part.url) : escapeTelegramHtml(part.text);
      return tags.reduceRight((body, name) => '<' + name + '>' + body + '</' + name + '>', html);
    }).join('');
  }
  return render(text, formatted);
}

function rowsOf(buttons, columns) {
  const rows = [];
  for (let index = 0; index < buttons.length; index += columns) rows.push(buttons.slice(index, index + columns));
  return rows;
}

function createStudioRuntime(studio, keyboardRules, messageParts) {
  const blocks = new Map(studio.blocks.map(block => [String(block.id), block]));
  const callbacks = new Map();
  const { buttonAction, buttonPlacement, buttonUrl, buttonStyles, keyboardColumns, chatTypes } = keyboardRules;

  function callbackData(descriptor) {
    const digest = createHash('sha256').update(JSON.stringify([studio.revision, descriptor])).digest('base64url');
    const key = 'bb:' + digest;
    callbacks.set(key, descriptor);
    return key;
  }

  function inlineAction(button, action, descriptor) {
    if (action === 'transition' || action === 'disabled') {
      return { callback_data: callbackData(action === 'disabled' ? { type: 'disabled' } : descriptor) };
    }
    if (action === 'url') return { url: button.referral?.redirectUrl || buttonUrl(button) };
    if (action === 'web_app') return { web_app: { url: buttonUrl(button) } };
    if (action === 'copy_text') return { copy_text: { text: button.value } };
    if (action === 'login_url') {
      return { login_url: {
        url: buttonUrl(button),
        ...(button.loginBot && { bot_username: button.loginBot.replace(/^@/, '') }),
        ...(button.forwardText && { forward_text: button.forwardText }),
        ...(button.requestWriteAccess && { request_write_access: true }),
      } };
    }
    if (action === 'switch_inline_query_chosen_chat') {
      const config = Object.fromEntries(Object.keys(chatTypes).filter(key => button.chatTypes?.[key]).map(key => [key, true]));
      return { [action]: { query: button.query || '', ...config } };
    }
    if (['switch_inline_query', 'switch_inline_query_current_chat'].includes(action)) return { [action]: button.query || '' };
    throw new Error('Unsupported Studio button action');
  }

  function keyboard(block, { back = false, loyalty = false, questionIndex, onComplete = false, succeeded = false } = {}) {
    const reply = [];
    const inline = [];
    const blockId = String(block.id);
    const systemInline = (block.systemKeyboardMode ?? block.keyboardMode) === 'inline';
    function system(text, type, details) {
      if (systemInline) {
        inline.push({ text, callback_data: callbackData({ type, blockId, ...details }) });
      } else reply.push({ text });
    }
    if (questionIndex !== undefined) {
      block.questions[questionIndex].options.forEach((label, index) => system(label, 'answer', { questionIndex, index }));
    }
    for (const button of block.buttons) {
      const action = buttonAction(button);
      const descriptor = { type: 'transition', blockId, buttonId: String(button.id), target: String(button.target ?? '') };
      const text = {
        text: button.label,
        ...(button.style && Object.hasOwn(buttonStyles, button.style) && { style: button.style }),
        ...(/^\d+$/.test(button.icon_custom_emoji_id || '') && { icon_custom_emoji_id: button.icon_custom_emoji_id }),
      };
      if (buttonPlacement(button, block) === 'inline') inline.push({ ...text, ...inlineAction(button, action, descriptor) });
      else reply.push({ ...text, ...(action === 'web_app' && { web_app: { url: buttonUrl(button) } }) });
    }

    if (back) system(systemLabels.back, 'back');
    if (loyalty) system(systemLabels.loyalty, 'loyalty');
    if (onComplete && succeeded && block.successTarget) system(systemLabels.continue, 'continue');
    if (onComplete && block.returnToStart) system(systemLabels.start, 'start');
    return {
      keyboard: rowsOf(reply, keyboardColumns(block, 'reply')),
      inlineKeyboard: rowsOf(inline, keyboardColumns(block, 'inline')),
      replyOptions: block.replyKeyboard || {},
    };
  }

  return {
    block: id => blocks.get(String(id)),
    callback: data => callbacks.get(data),
    format: (value, formatted) => formatStudioMessage(value, formatted, messageParts),
    keyboard,
  };
}

function callbackMatches(action, currentBlockId, quizState) {
  if (!action || String(currentBlockId) !== action.blockId) return false;
  if (action.type !== 'answer') return true;
  return quizState && !quizState.isCompleted && String(quizState.blockId) === action.blockId &&
    quizState.currentQuestionIndex === action.questionIndex;
}

function telegramMarkup(keyboard, inlineKeyboard, preferences = {}, removeReply = false) {
  const flags = { resize_keyboard: preferences.resize_keyboard !== false,
    ...Object.fromEntries(['is_persistent', 'one_time_keyboard', 'selective']
      .filter(key => typeof preferences[key] === 'boolean').map(key => [key, preferences[key]])) };
  const placeholder = preferences.input_field_placeholder?.trim();
  if (placeholder) flags.input_field_placeholder = [...placeholder].slice(0, 64).join('');
  const reply = keyboard.length ? { keyboard, ...flags } : removeReply ? { remove_keyboard: true } : undefined;
  const inline = inlineKeyboard.length ? { inline_keyboard: inlineKeyboard } : undefined;
  const force = preferences.force_reply ? { force_reply: true, ...(flags.selective && { selective: true }),
    ...(flags.input_field_placeholder && { input_field_placeholder: flags.input_field_placeholder }) } : undefined;
  return { reply, inline, force };
}

function availableMedia(files, uploadsDir) {
  return (files || []).flatMap(file => {
    const filename = file?.filename;
    if (typeof filename !== 'string' || filename !== basename(filename) || /[\\/]/.test(filename) ||
        filename === '.' || filename === '..') return [];
    const path = join(uploadsDir, filename);
    if (!existsSync(path)) return [];
    const kind = file.mimetype?.split('/', 1)[0];
    const type = { image: 'photo', video: 'video', audio: 'audio' }[kind] || 'document';
    return [{ type, media: { source: path, filename } }];
  });
}

function mediaBatches(media) {
  const batches = [];
  const groupType = ({ type }) => type === 'photo' || type === 'video' ? 'visual' : type;
  for (const item of media) {
    const last = batches.at(-1);
    if (last && last.length < 10 && groupType(last[0]) === groupType(item)) last.push(item);
    else batches.push([item]);
  }
  return batches;
}

async function sendTelegramMessage(ctx, html, files, {
  keyboard, inlineKeyboard, replyOptions, removeReply, uploadsDir, send = operation => operation(),
}) {
  const media = availableMedia(files, uploadsDir);
  const { reply, inline, force } = telegramMarkup(keyboard, inlineKeyboard, replyOptions, removeReply);
  const primary = inline || force || reply;
  async function replyText(text, markup) {
    const fallback = markup?.force_reply ? 'Напишите ответ' : markup?.keyboard || markup?.remove_keyboard ? 'Клавиатура' : 'Выберите действие';
    const parts = splitTelegramHtml(text.trim() ? text : fallback);
    for (const [index, part] of parts.entries()) {
      const attach = markup && index === parts.length - 1 ? { reply_markup: markup } : {};
      await send(() => ctx.reply(part, { ...htmlMode, ...attach }), 10000);
    }
  }

  if (reply && primary !== reply) await replyText('', reply);

  const mediaMethods = { photo: 'replyWithPhoto', video: 'replyWithVideo', audio: 'replyWithAudio', document: 'replyWithDocument' };
  const sendOne = (item, options) => send(() => ctx[mediaMethods[item.type]](item.media, options), 15000);
  const caption = html.replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot);/g, 'x');
  const captioned = media.length === 1 && caption.length <= 1024;
  try {
    if (captioned) {
      await sendOne(media[0], { ...htmlMode, ...(html && { caption: html }), ...(primary && { reply_markup: primary }) });
    } else {
      for (const batch of mediaBatches(media)) {
        if (batch.length > 1) await send(() => ctx.replyWithMediaGroup(batch), 20000);
        else await sendOne(batch[0], {});
      }
    }
  } catch (error) {
    if (error.response?.error_code !== 400) throw error;
    await replyText(html, primary);
    if (force && primary !== force) await replyText('', force);
    return;
  }
  if (!captioned && (html || primary || !media.length)) await replyText(html, primary);
  if (force && primary !== force) await replyText('', force);
}

function splitTelegramHtml(html) {
  if (html.length <= 4096) return [html];
  const chunks = [];
  const opened = [];
  const closeTags = () => [...opened].reverse().map(tag => '</' + tag.name + '>').join('');
  let chunk = '';
  let length = 0;
  for (const match of html.matchAll(/<(\/?)(a|b|i|u|s|code)(?: href="[^"]*")?>|&(?:amp|lt|gt|quot);|[\s\S]/gu)) {
    const [token, closing, tag] = match;
    if (tag) {
      chunk += token;
      if (closing) opened.pop();
      else opened.push({ name: tag, token });
      continue;
    }
    const size = token.startsWith('&') ? 1 : token.length;
    if (length + size > 4096) {
      chunks.push(chunk + closeTags());
      chunk = opened.map(tag => tag.token).join('');
      length = 0;
    }
    chunk += token;
    length += size;
  }
  chunks.push(chunk);
  return chunks;
}

module.exports = {
  callbackMatches, createStudioRuntime, escapeTelegramHtml, formatLegacyMessage, formatStudioMessage,
  isSystemLabel, russianOutcome, sendTelegramMessage, systemLabels, telegramMarkup,
};
