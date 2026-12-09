import { messagePlainText } from './message-format.js';

export const attachmentsOf = node => node.assets || (node.media ? [node.media] : []);

export function blockAttachments(block) {
  return [block, ...(block.questions || [])].flatMap(attachmentsOf);
}

export function blockSummaryText(block) {
  if (block.text) return messagePlainText(block.text, block.textFormatted);
  const question = block.questions?.[0];
  return messagePlainText(question?.text, question?.formatted);
}
