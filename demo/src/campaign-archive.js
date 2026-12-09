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

export function setBlocksArchived(bot, ids, archived, now) {
  const selected = [...new Set(ids)];
  if (archived) {
    const records = new Map([...(bot.published ?? []), ...bot.blocks].map(block => [block.id, block]));
    const when = new Date(now).toISOString();
    const added = selected.filter(id => !archivedCampaign(bot, id) && canArchiveBlock(records.get(id)));
    if (!added.length) return bot;
    const snapshots = Object.fromEntries(added.map(id => [id, { when, block: structuredClone(records.get(id)) }]));
    return { ...bot, archivedCampaigns: { ...bot.archivedCampaigns, ...snapshots } };
  }

  const restored = selected.filter(id => archivedCampaign(bot, id));
  if (!restored.length) return bot;
  const draftIds = new Set(bot.blocks.map(block => block.id));
  const archive = { ...bot.archivedCampaigns };
  const recovered = restored.filter(id => !draftIds.has(id)).map(id => archive[id].block);
  for (const id of restored) delete archive[id];
  return { ...bot, archivedCampaigns: archive, blocks: recovered.length ? [...bot.blocks, ...recovered] : bot.blocks };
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
