export const attachmentsOf = node => node.assets || (node.media ? [node.media] : []);

export function blockAttachments(block) {
  return [block, ...(block.questions || [])].flatMap(attachmentsOf);
}
