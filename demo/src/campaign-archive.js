export function archivedCampaign(bot, id) {
  const archive = bot.archivedCampaigns;
  return archive && Object.hasOwn(archive, id) ? archive[id] : undefined;
}

export function scenarioBlockRecords(bot) {
  const archived = Object.values(bot.archivedCampaigns ?? {}).map(item => item.block);
  return [...archived, ...(bot.published ?? []), ...bot.blocks];
}

export function interactiveBlocks(bot, type) {
  const blocks = scenarioBlockRecords(bot).filter(block => block.type === type);
  return [...new Map(blocks.map(block => [block.id, block])).values()];
}

export function canArchiveBlock(block) {
  return Boolean(block && block.type !== 'start');
}

export function setBlockArchived(bot, id, archived, now) {
  const entry = archivedCampaign(bot, id);
  if (Boolean(entry) === archived) return bot;

  const draft = bot.blocks.find(block => block.id === id);
  if (archived) {
    const block = draft ?? bot.published.find(block => block.id === id);
    if (!canArchiveBlock(block)) return bot;
    const snapshot = { when: new Date(now).toISOString(), block: structuredClone(block) };
    return { ...bot, archivedCampaigns: { ...bot.archivedCampaigns, [id]: snapshot } };
  }

  const archive = { ...bot.archivedCampaigns };
  delete archive[id];
  return { ...bot, archivedCampaigns: archive, blocks: draft ? bot.blocks : [...bot.blocks, entry.block] };
}

export function activeScenario(blocks, archive) {
  const ids = new Set(Object.keys(archive ?? {}));
  if (!ids.size) return blocks;
  return blocks.filter(block => !ids.has(block.id)).map(block => {
    const buttons = block.buttons?.filter(button => !ids.has(button.target));
    const successTarget = ids.has(block.successTarget) ? '' : block.successTarget;
    return buttons?.length === block.buttons?.length && successTarget === block.successTarget
      ? block : { ...block, buttons, successTarget };
  });
}
