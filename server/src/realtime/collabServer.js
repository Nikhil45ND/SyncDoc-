import http from 'node:http';
import { WebSocketServer } from 'ws';
import { DefaultPermissionChecker } from '../auth/permissionChecker.js';
import {
  FileSnapshotStore,
  RemoteHttpPersistenceAdapter,
} from '../persistence/snapshotStore.js';
import { WS_CLOSE_CODES } from '../types/collaboration.js';
import { RoomManager } from './roomManager.js';

function extractToken(req, url) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer.length > 0) return bearer;
  }

  const queryToken = url.searchParams.get('token');
  if (queryToken && queryToken.trim().length > 0) {
    return queryToken.trim();
  }

  return null;
}

function extractDocId(pathname, wsBasePath) {
  if (!pathname.startsWith(wsBasePath)) return null;
  const remainder = pathname.slice(wsBasePath.length).replace(/^\/+/, '');
  if (!remainder || remainder.includes('/')) return null;
  return decodeURIComponent(remainder);
}

function rejectUpgrade(socket, statusCode, message) {
  const statusText =
    statusCode === 400
      ? 'Bad Request'
      : statusCode === 401
        ? 'Unauthorized'
        : statusCode === 403
          ? 'Forbidden'
          : 'Not Found';

  socket.write(
    `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
      `Content-Type: text/plain; charset=utf-8\r\n` +
      `Connection: close\r\n\r\n` +
      `${message}`
  );
  socket.destroy();
}

export async function startCollabServer(config, deps = {}) {
  const permissionChecker =
    deps.permissionChecker ??
    new DefaultPermissionChecker({
      jwtSecret: config.jwtSecret,
      allowDevAuth: config.allowDevAuth,
      permissionApiUrl: config.permissionApiUrl,
      internalServiceToken: config.internalServiceToken,
    });

  const localStore = new FileSnapshotStore(config.snapshotDataDir);
  const persistence =
    deps.persistence ??
    (config.persistenceApiUrl
      ? new RemoteHttpPersistenceAdapter({
          persistenceApiUrl: config.persistenceApiUrl,
          internalServiceToken: config.internalServiceToken,
          fallback: localStore,
        })
      : localStore);

  const roomManager = new RoomManager({
    persistence,
    autosaveDebounceMs: config.autosaveDebounceMs,
    autosaveMaxIntervalMs: config.autosaveMaxIntervalMs,
  });

  const wss = new WebSocketServer({ noServer: true });

  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', config.corsOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    if (req.method === 'GET' && reqUrl.pathname === '/health') {
      const rooms = roomManager.listRoomMetrics();
      const totalClients = rooms.reduce((sum, r) => sum + r.clientCount, 0);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          service: 'syncdoc-collab',
          activeRooms: rooms.length,
          connectedClients: totalClients,
          timestamp: new Date().toISOString(),
        })
      );
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/rooms') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ rooms: roomManager.listRoomMetrics() }));
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname.startsWith('/rooms/')) {
      const docId = decodeURIComponent(reqUrl.pathname.slice('/rooms/'.length));
      const room = roomManager.getRoom(docId);
      if (!room) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Room not active' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ room: room.getMetrics() }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  server.on('upgrade', (req, socket, head) => {
    void (async () => {
      const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      const docId = extractDocId(reqUrl.pathname, config.wsPath);

      if (!docId) {
        rejectUpgrade(socket, 404, 'Invalid collaboration room path.');
        return;
      }

      const token = extractToken(req, reqUrl);
      const access = await permissionChecker.checkAccess({
        docId,
        token,
        devParams: {
          userId: reqUrl.searchParams.get('userId') ?? undefined,
          displayName: reqUrl.searchParams.get('name') ?? undefined,
          role: reqUrl.searchParams.get('role') ?? undefined,
        },
      });

      if (!access.allowed) {
        wss.handleUpgrade(req, socket, head, (ws) => {
          const closeCode =
            access.statusCode === 401
              ? WS_CLOSE_CODES.UNAUTHORIZED
              : WS_CLOSE_CODES.FORBIDDEN;
          ws.close(closeCode, access.reason);
        });
        return;
      }

      const room = await roomManager.getOrCreateRoom(docId);

      wss.handleUpgrade(req, socket, head, (ws) => {
        room.addClient(ws, access.user, access.role);
      });
    })().catch((err) => {
      console.error('[SyncDoc] Upgrade error:', err);
      rejectUpgrade(socket, 400, 'Failed to initialize collaboration session.');
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const address = server.address();
  const boundPort =
    typeof address === 'object' && address !== null ? address.port : config.port;

  return {
    port: boundPort,
    wsBaseUrl: `ws://localhost:${boundPort}${config.wsPath}`,
    roomManager,
    close: async () => {
      await roomManager.destroyAll();
      await new Promise((resolve) => {
        wss.close(() => {
          server.close(() => resolve());
        });
      });
    },
  };
}
