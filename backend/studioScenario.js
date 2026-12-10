const blockTypes = new Set(['start', 'message', 'quiz', 'trivia']);
const actionTypes = new Set(['transition', 'url', 'web_app', 'copy_text', 'login_url',
  'switch_inline_query_current_chat', 'switch_inline_query', 'switch_inline_query_chosen_chat', 'disabled']);
const chatOptions = ['allow_user_chats', 'allow_bot_chats', 'allow_group_chats', 'allow_channel_chats'];
const keyboardOptions = ['is_persistent', 'resize_keyboard', 'one_time_keyboard', 'selective', 'force_reply'];
const snapshotLimit = 2 * 1024 * 1024;
const versionLimit = 4 * 1024 * 1024;
const idPattern = /^[a-z0-9_.-]{1,128}$/i;
const filePattern = /^[a-z0-9][a-z0-9_.-]{0,250}$/i;
const referralChannelPattern = /^-?[1-9][0-9]{0,18}$/;
const referralIdPattern = /^[1-9][0-9]{0,18}$/;

function studioError(status, message, blockId) {
  return Object.assign(new Error(message), { status, blockId });
}

function invalid() {
  throw studioError(422, 'Некоректні дані сценарію.');
}

function record(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value;
}

function array(value) {
  if (!Array.isArray(value)) invalid();
  return value;
}

function text(value = '', max = 8192) {
  if (typeof value !== 'string' || value.length > max || value.includes('\u0000')) invalid();
  return value;
}

function identifier(value) {
  if (typeof value !== 'string' || !idPattern.test(value) || ['__proto__', 'prototype', 'constructor'].includes(value)) invalid();
  return value;
}

function filenameFromPath(value) {
  if (typeof value !== 'string' || !value.startsWith('/uploads/')) return '';
  try {
    const filename = decodeURIComponent(value.slice('/uploads/'.length));
    return filePattern.test(filename) ? filename : '';
  } catch {
    return '';
  }
}

function fileAsset(filename, name, type, size) {
  const kind = ['image', 'video', 'audio'].find(group => type.startsWith(group + '/')) ?? 'file';
  return {
    id: filename, filename, name: name || filename, type, kind, size,
    url: '/uploads/' + encodeURIComponent(filename),
  };
}

function importedAsset(file, preview) {
  const filename = file?.filename || filenameFromPath(file?.path ?? file);
  if (!filePattern.test(filename || '')) {
    return preview && { name: preview.name, type: preview.type, kind: preview.kind, size: preview.size, unavailable: true };
  }
  const name = preview?.name || file.originalname || filename;
  const type = typeof file.mimetype === 'string' ? file.mimetype : preview?.type ?? '';
  return fileAsset(filename, name, type, Number(file.size) || 0);
}

function draftAsset(value) {
  const asset = record(value);
  const name = text(asset.name, 255);
  const type = text(asset.type, 100);
  const size = Number.isSafeInteger(asset.size) && asset.size >= 0 ? asset.size : 0;
  const filename = asset.filename || filenameFromPath(asset.url);
  if (!filename && asset.unavailable === true) return { name, type, size, unavailable: true };
  if (typeof filename !== 'string' || !filePattern.test(filename)) {
    throw studioError(422, 'Спочатку завантажте вкладення на сервер.');
  }
  return fileAsset(filename, name, type, size);
}

function optionsRecord(value, inputs) {
  if (value === undefined) return {};
  const source = record(value);
  return Object.fromEntries(inputs.filter(key => Object.hasOwn(source, key)).map(key => {
    if (typeof source[key] !== 'boolean') invalid();
    return [key, source[key]];
  }));
}

function optionalChoice(value, options) {
  if (value == null) return undefined;
  if (!options.includes(value)) invalid();
  return value;
}

function draftButton(value) {
  const source = record(value);
  const target = text(source.target, 128);
  if (target) identifier(target);
  const action = optionalChoice(source.action, [...actionTypes]);
  const placement = optionalChoice(source.placement, ['inline', 'reply']);
  const style = optionalChoice(source.style, ['', 'primary', 'success', 'danger']);
  return {
    id: identifier(source.id), label: text(source.label, 256), target, url: text(source.url, 4096),
    ...(action === undefined ? {} : { action }),
    ...(placement === undefined ? {} : { placement }),
    ...(style === undefined ? {} : { style }),
    ...(action === 'url' && source.referral != null && { referral: draftReferral(source.referral) }),
    icon_custom_emoji_id: text(source.icon_custom_emoji_id, 24),
    value: text(source.value, 256), query: text(source.query, 256),
    forwardText: text(source.forwardText, 256), loginBot: text(source.loginBot, 32),
    requestWriteAccess: source.requestWriteAccess === true,
    chatTypes: optionsRecord(source.chatTypes, chatOptions),
  };
}

function draftReferral(value) {
  const source = record(value);
  const chatId = text(source.chatId, 20);
  const linkId = text(source.linkId, 19);
  const parameters = array(source.parameters ?? []);
  if (!referralChannelPattern.test(chatId) || !referralIdPattern.test(linkId) || parameters.length > 20) invalid();
  return { chatId, linkId, name: text(source.name, 500), replace: source.replace === true,
    parameters: parameters.map(row => {
      const item = record(row);
      return { key: text(item.key, 64), value: text(item.value, 512) };
    }) };
}

function draftQuestion(value) {
  const source = record(value);
  if (!Number.isInteger(source.correct)) invalid();
  return {
    text: text(source.text), formatted: source.formatted === true,
    options: array(source.options).map(option => text(option, 256)), correct: source.correct,
    assets: array(source.assets ?? []).map(draftAsset),
  };
}

function coordinate(value) {
  if (!Number.isFinite(value)) invalid();
  return value;
}

const layoutColumns = [1, 2, 3, 4, 5, 6, 7, 8];
const layouts = ['inline', 'reply'];
const layoutOptions = {
  keyboardMode: layouts, systemKeyboardMode: layouts,
  keyboardColumns: layoutColumns, inlineColumns: layoutColumns, replyColumns: layoutColumns,
};

function draftBlock(value) {
  const source = record(value);
  const id = identifier(source.id);
  if (!blockTypes.has(source.type) || (source.type === 'start') !== (id === 'start')) invalid();
  const buttons = array(source.buttons).map(draftButton);
  if (new Set(buttons.map(button => button.id)).size !== buttons.length) invalid();
  const successTarget = text(source.successTarget, 128);
  if (successTarget) identifier(successTarget);
  const keyboardLayout = Object.fromEntries(Object.entries(layoutOptions)
    .map(([key, choices]) => [key, optionalChoice(source[key], choices)])
    .filter(([, value]) => value !== undefined));
  return {
    id, type: source.type, title: text(source.title, 256), text: text(source.text), textFormatted: source.textFormatted === true,
    command: text(source.command, 64), description: text(source.description, 256), directEntry: source.directEntry === true,
    x: coordinate(source.x), y: coordinate(source.y), buttons, assets: array(source.assets ?? []).map(draftAsset),
    questions: array(source.questions).map(draftQuestion), answer: text(source.answer),
    success: text(source.success), successFormatted: source.successFormatted === true,
    failure: text(source.failure), failureFormatted: source.failureFormatted === true,
    successTarget, returnToStart: source.returnToStart === true,
    ...keyboardLayout,
    replyKeyboard: {
      ...optionsRecord(source.replyKeyboard, keyboardOptions),
      input_field_placeholder: text(source.replyKeyboard?.input_field_placeholder, 64),
    },
  };
}

function readDraft(value) {
  const body = record(value);
  if (Buffer.byteLength(JSON.stringify(body)) > snapshotLimit) throw studioError(413, 'Сценарій завеликий.');
  const blocks = array(body.blocks).map(draftBlock);
  if (new Set(blocks.map(block => block.id)).size !== blocks.length) invalid();
  const archivedCampaigns = Object.fromEntries(Object.entries(record(body.archivedCampaigns ?? {})).map(([id, entry]) => {
    const block = draftBlock(record(entry).block);
    if (id !== block.id || block.type === 'start' || typeof entry.when !== 'string' || !Number.isFinite(Date.parse(entry.when))) invalid();
    return [id, { block, when: new Date(entry.when).toISOString() }];
  }));
  return { blocks, archivedCampaigns };
}

function metadata(doc) {
  const hasPublished = doc.hasPublished ?? Boolean(doc.editorState?.blocks?.length);
  return {
    id: doc.id,
    name: doc.name || doc.id,
    handle: String(doc.username || doc.botUsername || doc.handle || '').replace(/^@/, ''),
    status: doc.isActive ? 'active' : hasPublished ? 'paused' : 'draft',
    ...(doc.updatedAt && { updated: doc.updatedAt }),
  };
}

function compatibleId(id) {
  // The legacy Telegram /start parser looks up numerical deep-link IDs as numbers.
  const numeric = Number(id);
  return Number.isSafeInteger(numeric) && String(numeric) === id ? numeric : id;
}

function legacyMedia(assets) {
  return (assets || []).filter(asset => asset.filename && filePattern.test(asset.filename)).map(asset => ({
    filename: asset.filename, originalname: asset.name, mimetype: asset.type, size: asset.size,
    path: '/uploads/' + asset.filename,
  }));
}

function toEditorState(blocks, previous, revision, legacyDirectIds = []) {
  const connections = [];
  const legacyBlocks = blocks.map(block => {
    const blockId = compatibleId(block.id);
    const buttons = block.buttons.map(button => {
      const id = compatibleId(button.id);
      if ((button.action ?? 'transition') === 'transition' && button.target && !['loyalty', 'url'].includes(button.target)) {
        connections.push({ from: { blockId, buttonId: id }, to: compatibleId(button.target) });
      }
      return { id, text: button.label, ...(button.target === 'url' || button.action === 'url' ? { url: button.url } : {}) };
    });
    if (block.successTarget && ['quiz', 'trivia'].includes(block.type) && block.successTarget !== 'loyalty') {
      connections.push({ from: { blockId, buttonId: block.type + '_success' }, to: compatibleId(block.successTarget) });
    }
    return {
      id: blockId, name: block.title, type: block.type, message: block.text, command: block.command, description: block.description || block.title,
      buttons, mediaFiles: legacyMedia(block.assets), position: { x: block.x, y: block.y },
      questions: block.questions.map((question, index) => ({
        id: index + 1, message: question.text, mediaFiles: legacyMedia(question.assets),
        buttons: question.options.map((option, optionIndex) => ({ id: optionIndex + 1, text: option, isCorrect: optionIndex === question.correct })),
      })),
      correctAnswerVariants: block.answer.split(',').map(answer => answer.trim()).filter(Boolean),
      successMessage: block.success, failureMessage: block.failure,
      finalSuccessMessage: block.success, finalFailureMessage: block.failure,
      returnToStartOnComplete: block.returnToStart,
    };
  });
  return {
    blocks: legacyBlocks, connections, pan: previous?.pan ?? { x: 0, y: 0 }, scale: previous?.scale ?? 1,
    studio: { schemaVersion: 1, revision, blocks, legacyDirectIds },
  };
}

async function legacyBlocks(doc) {
  const { mapBot } = await import('../demo/server/projection/scenarios.js');
  const projection = mapBot(doc, 0);
  const oldBlocks = Array.isArray(doc.editorState?.blocks) ? doc.editorState.blocks : [];
  const raw = new Map(oldBlocks.filter(Boolean).map(block => [String(block.id), block]));
  function projectAssets(files, previews) {
    return (Array.isArray(files) ? files : []).map(file => {
      const filename = file?.filename || filenameFromPath(file?.path ?? file);
      const preview = previews.find(asset => asset.thumbnail === '/api/workspace/thumbnails/' + filename ||
        asset.name === file?.originalname);
      return importedAsset(file, preview);
    }).filter(Boolean);
  }
  return {
    ...projection,
    blocks: projection.blocks.map(block => {
      const old = raw.get(block.id);
      const questions = old?.questions?.length ? old.questions : [old];
      return {
        ...block, description: typeof old?.description === 'string' ? old.description : '',
        assets: projectAssets(old?.mediaFiles, block.assets),
        questions: block.questions.map((question, index) => ({
          ...question, assets: projectAssets(questions[index]?.mediaFiles, question.assets),
        })),
      };
    }),
  };
}

async function studioBot(doc) {
  const { withResultMessages } = await import('../demo/src/bot-copy.js');
  const details = metadata(doc);
  const stored = doc.editorState?.studio;
  const studio = stored?.schemaVersion === 1 && Array.isArray(stored.blocks) && Number.isSafeInteger(stored.revision) ? stored : null;
  const legacy = studio ? null : await legacyBlocks(doc);
  const rawPublished = studio?.blocks ?? (details.status === 'draft' ? [] : legacy.published.length ? legacy.blocks : []);
  const draft = doc.studioDraft?.blocks ?? studio?.blocks ?? legacy.blocks;
  const published = rawPublished.map(withResultMessages);
  return {
    ...details, color: 'blue', icon: 'pulse', blocks: draft === rawPublished ? published : draft.map(withResultMessages),
    archivedCampaigns: doc.studioDraft?.archivedCampaigns ?? {},
    published, revision: studio?.revision ?? legacy.revision,
    legacyDirectIds: studio?.legacyDirectIds ?? [],
    versions: doc.studioVersions ?? (published.length ? [{ revision: studio?.revision ?? 1, blocks: published, when: legacy?.updated ?? '' }] : []),
  };
}

function preserveLegacyDirectLinks(bot, blocks, legacy) {
  const previousIds = new Set(legacy ? bot.published.map(block => block.id) : bot.legacyDirectIds);
  const current = new Set(blocks.map(block => block.id));
  const draft = new Set(bot.blocks.map(block => block.id));
  const unchanged = bot.published.filter(block => previousIds.has(block.id) && draft.has(block.id) &&
    !current.has(block.id) && !Object.hasOwn(bot.archivedCampaigns, block.id));
  const legacyDirectIds = unchanged.map(block => block.id);
  const destinations = new Set([...current, ...legacyDirectIds, 'loyalty']);
  const retained = unchanged.map(block => ({
    ...block,
    buttons: block.buttons.filter(button => {
      const action = button.action ?? (button.target === 'url' ? 'url' : 'transition');
      return action !== 'transition' || !button.target || destinations.has(button.target);
    }),
    successTarget: destinations.has(block.successTarget) ? block.successTarget : '',
  }));
  return { published: [...blocks, ...retained], legacyDirectIds };
}

function storedVersions(versions) {
  let bytes = 0;
  let first = versions.length;
  for (let index = versions.length - 1; index >= 0; index--) {
    bytes += Buffer.byteLength(JSON.stringify(versions[index]));
    if (bytes > versionLimit) break;
    first = index;
  }
  return versions.slice(first);
}

module.exports = { metadata, studioBot, readDraft, toEditorState, storedVersions, studioError, preserveLegacyDirectLinks,
  referralChannelPattern, referralIdPattern };
