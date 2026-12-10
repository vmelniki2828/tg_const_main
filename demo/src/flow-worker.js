import { arrangeBlocks, suggestCompactLayout } from './arrange-flow.js';
import { flowConnections, flowPaths, loadFlowRouter, routeFlowLinks } from './flow-routing.js';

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
      const library = await loadFlowRouter();
      const routes = routeFlowLinks(library, positions, links);
      result = { routes, paths: flowPaths(routes) };
    }
    self.postMessage({ id, result });
  } catch {
    self.postMessage({ id, failed: true });
  }
};
