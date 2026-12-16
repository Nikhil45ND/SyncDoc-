import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();

function parsePositiveInt(raw, fallback) {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseOptionalString(raw) {
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

export function loadServerConfig() {
  const rawWsPath = process.env.COLLAB_WS_PATH?.trim() || '/collab';
  const normalizedWsPath = rawWsPath.startsWith('/') ? rawWsPath : `/${rawWsPath}`;

  return {
    port: parsePositiveInt(process.env.COLLAB_PORT, 4001),
    wsPath: normalizedWsPath.replace(/\/+$/, '') || '/collab',
    jwtSecret: process.env.JWT_SECRET?.trim() || 'syncdoc-dev-secret-change-in-production',
    autosaveDebounceMs: parsePositiveInt(process.env.AUTOSAVE_DEBOUNCE_MS, 1500),
    autosaveMaxIntervalMs: parsePositiveInt(process.env.AUTOSAVE_MAX_INTERVAL_MS, 10000),
    snapshotDataDir: process.env.SNAPSHOT_DATA_DIR?.trim() || '.data/snapshots',
    permissionApiUrl: parseOptionalString(process.env.PERMISSION_API_URL),
    persistenceApiUrl: parseOptionalString(process.env.PERSISTENCE_API_URL),
    internalServiceToken: parseOptionalString(process.env.INTERNAL_SERVICE_TOKEN),
    allowDevAuth: (process.env.ALLOW_DEV_AUTH ?? 'true').toLowerCase() === 'true',
    corsOrigin: process.env.CORS_ORIGIN?.trim() || 'http://localhost:5173',
  };
}
