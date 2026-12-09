import { decodeAttachmentName } from '../src/attachment-name.js';
import { blockAttachments } from '../src/flow-content.js';

const signature = asset => JSON.stringify([decodeAttachmentName(asset.name), asset.type, asset.size]);

export function restoreFlowThumbnails(bots, baseline) {
  const byId = new Map(baseline.map(bot => [bot.id, bot]));
  return bots.map(bot => {
    const source = byId.get(bot.id);
    if (!source) return bot;
    const previews = new Map();
    for (const asset of [...(source.blocks || []), ...(source.published || [])].flatMap(blockAttachments)) {
      if (!asset.thumbnail) continue;
      const id = signature(asset);
      previews.set(id, !previews.has(id) || previews.get(id) === asset.thumbnail ? asset.thumbnail : null);
    }
    if (!previews.size) return bot;

    function restore(node) {
      if (!node.assets) return node;
      const assets = node.assets.map(asset => {
        if (asset.thumbnail || !asset.unavailable) return asset;
        const thumbnail = previews.get(signature(asset));
        return thumbnail ? { ...asset, thumbnail } : asset;
      });
      return { ...node, assets };
    }
    const blocks = (values = []) => values.map(block => ({ ...restore(block), questions: (block.questions || []).map(restore) }));
    return { ...bot, blocks: blocks(bot.blocks), published: blocks(bot.published),
      versions: bot.versions?.map(version => ({ ...version, blocks: blocks(version.blocks) })) || [] };
  });
}
