import { loadServerConfig } from './config/env.js';
import { startCollabServer } from './realtime/collabServer.js';

async function main() {
  const config = loadServerConfig();
  const running = await startCollabServer(config);

  console.log(
    `[SyncDoc] Real-time collaboration server listening on http://localhost:${running.port} (WS: ${running.wsBaseUrl}/:docId)`
  );

  const handleShutdown = (signal) => {
    console.log(`\n[SyncDoc] Received ${signal}, flushing autosave and shutting down...`);
    void running.close().then(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', () => handleShutdown('SIGINT'));
  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
}

void main().catch((err) => {
  console.error('[SyncDoc] Fatal server startup error:', err);
  process.exit(1);
});
