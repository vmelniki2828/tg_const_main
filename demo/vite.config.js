import { defineConfig } from 'vite';

export default defineConfig(async ({ mode }) => {
  const optimizeDeps = { exclude: ['libavoid-js'] };
  const worker = { format: 'es' };
  if (mode !== 'workspace') return { optimizeDeps, worker };
  const { localMongoWorkspace } = await import('./server/workspace-api.js');
  const workspace = localMongoWorkspace({
    database: process.env.BRANDBOT_CLONE_DB,
    port: process.env.BRANDBOT_CLONE_PORT ? Number(process.env.BRANDBOT_CLONE_PORT) : undefined,
  });
  function attach(server) {
    server.middlewares.use(workspace.middleware);
    server.httpServer?.once('close', () => void workspace.close());
  }
  return {
    optimizeDeps,
    worker,
    define: { 'import.meta.env.VITE_BRANDBOT_WORKSPACE': JSON.stringify('1') },
    server: { host: '127.0.0.1', port: 4178, strictPort: true },
    preview: { host: '127.0.0.1', port: 4178, strictPort: true },
    plugins: [{ name: 'brandbot-local-workspace', configureServer: attach, configurePreviewServer: attach }],
  };
});
