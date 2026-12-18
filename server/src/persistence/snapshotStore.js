import fs from 'node:fs/promises';
import path from 'node:path';

function sanitizeDocId(docId) {
  return docId.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export class InMemorySnapshotStore {
  constructor() {
    this.store = new Map();
  }

  async loadSnapshot(docId) {
    const existing = this.store.get(docId);
    return existing ? new Uint8Array(existing) : null;
  }

  async saveSnapshot(snapshot) {
    this.store.set(snapshot.docId, new Uint8Array(snapshot.update));
  }
}

export class FileSnapshotStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
  }

  async loadSnapshot(docId) {
    const filePath = this.resolvePath(docId);
    try {
      const buf = await fs.readFile(filePath);
      return new Uint8Array(buf);
    } catch (err) {
      if (err instanceof Error && 'code' in err && err.code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  async saveSnapshot(snapshot) {
    await fs.mkdir(this.dataDir, { recursive: true });
    const filePath = this.resolvePath(snapshot.docId);
    const tmpPath = `${filePath}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, snapshot.update);
    await fs.rename(tmpPath, filePath);
  }

  resolvePath(docId) {
    return path.join(this.dataDir, `${sanitizeDocId(docId)}.yjs`);
  }
}

/**
 * Persistence adapter that delegates snapshot storage to Member 2's backend
 * REST API (`GET/PUT {persistenceApiUrl}/{docId}/snapshot`) with base64-encoded
 * Yjs binary state, falling back to a local store when configured.
 */
export class RemoteHttpPersistenceAdapter {
  constructor(options) {
    this.options = options;
  }

  async loadSnapshot(docId) {
    const endpoint = `${this.options.persistenceApiUrl.replace(/\/+$/, '')}/${encodeURIComponent(docId)}/snapshot`;
    try {
      const res = await fetch(endpoint, {
        method: 'GET',
        headers: this.buildHeaders(),
      });
      if (res.status === 404) {
        return this.options.fallback ? this.options.fallback.loadSnapshot(docId) : null;
      }
      if (!res.ok) {
        throw new Error(`Remote load failed with HTTP ${res.status}`);
      }
      const data = await res.json();
      if (typeof data === 'object' && data !== null && typeof data.snapshotBase64 === 'string') {
        return new Uint8Array(Buffer.from(data.snapshotBase64, 'base64'));
      }
      return null;
    } catch {
      return this.options.fallback ? this.options.fallback.loadSnapshot(docId) : null;
    }
  }

  async saveSnapshot(snapshot) {
    if (this.options.fallback) {
      await this.options.fallback.saveSnapshot(snapshot);
    }

    const endpoint = `${this.options.persistenceApiUrl.replace(/\/+$/, '')}/${encodeURIComponent(snapshot.docId)}/snapshot`;
    const res = await fetch(endpoint, {
      method: 'PUT',
      headers: {
        ...this.buildHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        docId: snapshot.docId,
        snapshotBase64: Buffer.from(snapshot.update).toString('base64'),
        updatedAt: snapshot.updatedAt,
        version: snapshot.version,
      }),
    });

    if (!res.ok) {
      throw new Error(`Remote snapshot save failed with HTTP ${res.status}`);
    }
  }

  buildHeaders() {
    const headers = {
      Accept: 'application/json',
    };
    if (this.options.internalServiceToken) {
      headers['X-Internal-Service-Token'] = this.options.internalServiceToken;
    }
    return headers;
  }
}
