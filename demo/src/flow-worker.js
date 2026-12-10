import { arrangeBlocks, suggestCompactLayout } from './arrange-flow.js';
import { flowConnections, layoutFlowLinks } from './flow-routing.js';

self.onmessage = async ({ data: { id, task, blocks } }) => {
  try {
    let result;
    if (task === 'suggest') {
      result = suggestCompactLayout(blocks);
    } else if (task === 'arrange') {
      result = arrangeBlocks(blocks);
    } else {
      const positions = new Map(blocks.map(block => [block.id, block]));
      const { links } = flowConnections(positions);
      result = await layoutFlowLinks(positions, links);
    }
    self.postMessage({ id, result });
  } catch {
    self.postMessage({ id, failed: true });
  }
};
