import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness';
import { WebSocket } from 'ws';
import {
  encodeAwarenessUpdateMessage,
  encodeDocUpdateMessage,
  encodeSyncStep1Message,
  handleIncomingYjsMessage,
} from './yjsSyncProtocol.js';

function isObjectRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Represents a live collaborative Yjs room for a single document.
 * Coordinates Y.Doc updates, Awareness presence/cursors, block-editing states,
 * viewer read-only enforcement, and debounced + disconnect autosave.
 */
export class DocumentRoom {
  constructor(options) {
    this.docId = options.docId;
    this.persistence = options.persistence;
    this.autosaveDebounceMs = options.autosaveDebounceMs;
    this.autosaveMaxIntervalMs = options.autosaveMaxIntervalMs;
    this.onEmpty = options.onEmpty;

    this.clients = new Map();
    this.debounceTimer = null;
    this.maxIntervalTimer = null;
    this.dirty = false;
    this.version = 0;
    this.lastSavedAt = null;
    this.initPromise = null;
    this.saveInFlight = Promise.resolve();
    this.destroyed = false;

    this.doc = new Y.Doc({ gc: true });
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.awareness.setLocalState(null);

    this.handleDocUpdate = (update, origin) => {
      if (origin === 'persistence-init') return;

      const encodedMessage = encodeDocUpdateMessage(update);
      for (const conn of this.clients.values()) {
        if (conn !== origin) {
          this.sendBytes(conn.ws, encodedMessage);
        }
      }

      this.dirty = true;
      this.scheduleAutosave();
    };

    this.handleAwarenessUpdate = (changes, origin) => {
      const changedClients = [...changes.added, ...changes.updated, ...changes.removed];
      if (changedClients.length === 0) return;

      const message = encodeAwarenessUpdateMessage(this.awareness, changedClients);
      for (const conn of this.clients.values()) {
        if (conn !== origin) {
          this.sendBytes(conn.ws, message);
        }
      }
    };

    this.doc.on('update', this.handleDocUpdate);
    this.awareness.on('update', this.handleAwarenessUpdate);
  }

  async ensureLoaded() {
    if (!this.initPromise) {
      this.initPromise = this.loadInitialState();
    }
    return this.initPromise;
  }

  addClient(ws, user, role) {
    if (this.destroyed) {
      ws.close(1011, 'Room is shutting down');
      return;
    }

    const conn = {
      ws,
      user,
      role,
      controlledAwarenessIds: new Set(),
    };
    this.clients.set(ws, conn);

    ws.on('message', (data, isBinary) => {
      if (!isBinary) return;
      const bytes = this.toUint8Array(data);
      handleIncomingYjsMessage(bytes, {
        doc: this.doc,
        awareness: this.awareness,
        role: conn.role,
        originTag: conn,
        sendReply: (payload) => this.sendBytes(ws, payload),
        trackAwarenessClient: (clientId) => {
          conn.controlledAwarenessIds.add(clientId);
        },
      });
    });

    ws.on('close', () => {
      this.removeClient(ws);
    });

    ws.on('error', () => {
      this.removeClient(ws);
    });

    this.sendBytes(ws, encodeSyncStep1Message(this.doc));
    const awarenessStates = Array.from(this.awareness.getStates().keys());
    if (awarenessStates.length > 0) {
      this.sendBytes(ws, encodeAwarenessUpdateMessage(this.awareness, awarenessStates));
    }
  }

  getMetrics() {
    let editors = 0;
    let viewers = 0;
    for (const client of this.clients.values()) {
      if (client.role === 'viewer') {
        viewers += 1;
      } else {
        editors += 1;
      }
    }

    const activeBlocks = {};
    for (const [, state] of this.awareness.getStates()) {
      if (!isObjectRecord(state)) continue;
      const userField = isObjectRecord(state.user) ? state.user : null;
      const blockId =
        typeof state.activeBlockId === 'string'
          ? state.activeBlockId
          : userField && typeof userField.activeBlockId === 'string'
            ? userField.activeBlockId
            : null;

      if (blockId && userField) {
        const userId = typeof userField.userId === 'string' ? userField.userId : 'unknown';
        const displayName = typeof userField.name === 'string' ? userField.name : userId;
        const color = typeof userField.color === 'string' ? userField.color : '#2563EB';
        activeBlocks[blockId] = { userId, displayName, color };
      }
    }

    return {
      docId: this.docId,
      clientCount: this.clients.size,
      editors,
      viewers,
      dirty: this.dirty,
      version: this.version,
      lastSavedAt: this.lastSavedAt,
      activeBlocks,
    };
  }

  async flushAutosave() {
    this.clearTimers();
    if (!this.dirty) {
      await this.saveInFlight;
      return;
    }

    this.dirty = false;
    const encoded = Y.encodeStateAsUpdate(this.doc);
    const nextVersion = this.version + 1;
    const timestamp = new Date().toISOString();

    this.saveInFlight = this.saveInFlight
      .then(async () => {
        await this.persistence.saveSnapshot({
          docId: this.docId,
          update: encoded,
          updatedAt: timestamp,
          version: nextVersion,
        });
        this.version = nextVersion;
        this.lastSavedAt = timestamp;
      })
      .catch((err) => {
        this.dirty = true;
        console.error(`[SyncDoc] Autosave failed for ${this.docId}:`, err);
      });

    await this.saveInFlight;
  }

  async destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.clearTimers();

    for (const conn of this.clients.values()) {
      if (conn.ws.readyState === WebSocket.OPEN) {
        conn.ws.close(1001, 'Server shutting down');
      }
    }
    this.clients.clear();

    await this.flushAutosave();
    this.doc.off('update', this.handleDocUpdate);
    this.awareness.off('update', this.handleAwarenessUpdate);
    this.awareness.destroy();
    this.doc.destroy();
  }

  async loadInitialState() {
    const saved = await this.persistence.loadSnapshot(this.docId);
    if (saved && saved.byteLength > 0) {
      Y.applyUpdate(this.doc, saved, 'persistence-init');
      this.dirty = false;
    }
  }

  removeClient(ws) {
    const conn = this.clients.get(ws);
    if (!conn) return;

    this.clients.delete(ws);

    if (conn.controlledAwarenessIds.size > 0) {
      awarenessProtocol.removeAwarenessStates(
        this.awareness,
        Array.from(conn.controlledAwarenessIds),
        'disconnect'
      );
    }

    if (this.clients.size === 0 && !this.destroyed) {
      void this.flushAutosave().finally(() => {
        if (this.clients.size === 0 && !this.destroyed) {
          this.onEmpty(this.docId);
        }
      });
    }
  }

  scheduleAutosave() {
    if (this.destroyed) return;

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      void this.flushAutosave();
    }, this.autosaveDebounceMs);

    if (!this.maxIntervalTimer) {
      this.maxIntervalTimer = setTimeout(() => {
        void this.flushAutosave();
      }, this.autosaveMaxIntervalMs);
    }
  }

  clearTimers() {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.maxIntervalTimer) {
      clearTimeout(this.maxIntervalTimer);
      this.maxIntervalTimer = null;
    }
  }

  sendBytes(ws, payload) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }

  toUint8Array(data) {
    if (Buffer.isBuffer(data)) {
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }
    if (Array.isArray(data)) {
      const merged = Buffer.concat(data);
      return new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength);
    }
    return new Uint8Array(data);
  }
}

export class RoomManager {
  constructor(options) {
    this.rooms = new Map();
    this.pendingLoads = new Map();
    this.options = options;
  }

  async getOrCreateRoom(docId) {
    const existing = this.rooms.get(docId);
    if (existing) {
      await existing.ensureLoaded();
      return existing;
    }

    const inflight = this.pendingLoads.get(docId);
    if (inflight) {
      return inflight;
    }

    const loadPromise = (async () => {
      const room = new DocumentRoom({
        docId,
        persistence: this.options.persistence,
        autosaveDebounceMs: this.options.autosaveDebounceMs,
        autosaveMaxIntervalMs: this.options.autosaveMaxIntervalMs,
        onEmpty: (id) => {
          void this.evictIfEmpty(id);
        },
      });
      await room.ensureLoaded();
      this.rooms.set(docId, room);
      this.pendingLoads.delete(docId);
      return room;
    })();

    this.pendingLoads.set(docId, loadPromise);
    return loadPromise;
  }

  getRoom(docId) {
    return this.rooms.get(docId);
  }

  listRoomMetrics() {
    return Array.from(this.rooms.values()).map((room) => room.getMetrics());
  }

  async flushAll() {
    await Promise.all(Array.from(this.rooms.values()).map((room) => room.flushAutosave()));
  }

  async destroyAll() {
    const allRooms = Array.from(this.rooms.values());
    this.rooms.clear();
    await Promise.all(allRooms.map((room) => room.destroy()));
  }

  async evictIfEmpty(docId) {
    const room = this.rooms.get(docId);
    if (!room) return;
    if (room.getMetrics().clientCount === 0) {
      this.rooms.delete(docId);
      await room.destroy();
    }
  }
}
