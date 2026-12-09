export function flowLinks(block) {
  const buttons = block.buttons || [];
  return block.successTarget ? [...buttons, { id: 'success', label: 'Після успіху', onSuccess: true, target: block.successTarget }] : buttons;
}

export function connectedGroups(blocks) {
  const related = new Map(blocks.map(block => [block.id, new Set()]));
  for (const block of blocks) {
    for (const { target } of flowLinks(block)) {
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
