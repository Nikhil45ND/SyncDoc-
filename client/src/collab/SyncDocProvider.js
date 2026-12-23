import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const MESSAGE_READONLY_REJECTED = 2;

const WS_CLOSE_UNAUTHORIZED = 4401;
const WS_CLOSE_FORBIDDEN = 4403;

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCollabRole(value) {
  return value === 'owner' || value === 'editor' || value === 'viewer';
}

/**
 * Browser WebSocket provider for Yjs + Awareness with:
 * - JWT / role authentication query & close-code handling (4401/4403)
 * - Exponential backoff reconnection without losing offline Y.Doc edits
 * - Online collaborator presence, live cursor awareness, and active block indicators
 */
export class SyncDocProvider {
  constructor(doc, config) {
    this.doc = doc;
    this.config = config;
    this.maxReconnectDelayMs = config.maxReconnectDelayMs ?? 15000;
    this.awareness = new awarenessProtocol.Awareness(this.doc);

    this.statusListeners = new Set();
    this.awarenessListeners = new Set();
    this.readOnlyListeners = new Set();

    this.ws = null;
    this.status = 'disconnected';
    this.errorMessage = null;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.shouldReconnect = true;
    this.destroyed = false;

    this.awareness.setLocalState({
      user: {
        userId: config.userId,
        name: config.displayName,
        color: config.color,
        role: config.role,
      },
      activeBlockId: null,
    });

    this.handleDocUpdate = (update, origin) => {
      if (origin === this) return;
      if (this.config.role === 'viewer') return;

      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      this.sendBytes(encoding.toUint8Array(encoder));
    };

    this.handleAwarenessUpdate = (changes, origin) => {
      for (const listener of this.awarenessListeners) {
        listener(this.getCollaborators());
      }

      if (origin === this) return;
      const changedClients = [...changes.added, ...changes.updated, ...changes.removed];
      if (changedClients.length === 0) return;

      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(this.awareness, changedClients)
      );
      this.sendBytes(encoding.toUint8Array(encoder));
    };

    this.handleBeforeUnload = () => {
      awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], 'window-unload');
    };

    this.doc.on('update', this.handleDocUpdate);
    this.awareness.on('update', this.handleAwarenessUpdate);
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', this.handleBeforeUnload);
    }

    this.connect();
  }

  getStatus() {
    return this.status;
  }

  getErrorMessage() {
    return this.errorMessage;
  }

  onStatusChange(listener) {
    this.statusListeners.add(listener);
    listener(this.status, this.errorMessage);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  onAwarenessChange(listener) {
    this.awarenessListeners.add(listener);
    listener(this.getCollaborators());
    return () => {
      this.awarenessListeners.delete(listener);
    };
  }

  onReadOnlyNotice(listener) {
    this.readOnlyListeners.add(listener);
    return () => {
      this.readOnlyListeners.delete(listener);
    };
  }

  setActiveBlock(blockId) {
    this.awareness.setLocalStateField('activeBlockId', blockId);
  }

  getCollaborators() {
    const result = [];
    const selfClientId = this.doc.clientID;

    for (const [clientId, rawState] of this.awareness.getStates()) {
      if (!isRecord(rawState)) continue;
      const userObj = isRecord(rawState.user) ? rawState.user : null;
      if (!userObj) continue;

      const userId = typeof userObj.userId === 'string' ? userObj.userId : `client-${clientId}`;
      const name = typeof userObj.name === 'string' ? userObj.name : userId;
      const color = typeof userObj.color === 'string' ? userObj.color : '#2563EB';
      const role = isCollabRole(userObj.role) ? userObj.role : 'editor';
      const activeBlockId =
        typeof rawState.activeBlockId === 'string' ? rawState.activeBlockId : null;

      result.push({
        clientId,
        userId,
        name,
        color,
        role,
        activeBlockId,
        isSelf: clientId === selfClientId,
      });
    }

    return result.sort((a, b) => {
      if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  reconnect() {
    if (this.destroyed) return;
    this.shouldReconnect = true;
    this.reconnectAttempts = 0;
    this.clearReconnectTimer();
    this.closeSocket();
    this.connect();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.shouldReconnect = false;
    this.clearReconnectTimer();

    awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], 'window-unload');
    this.closeSocket();

    this.doc.off('update', this.handleDocUpdate);
    this.awareness.off('update', this.handleAwarenessUpdate);
    if (typeof window !== 'undefined') {
      window.removeEventListener('beforeunload', this.handleBeforeUnload);
    }
    this.awareness.destroy();
    this.statusListeners.clear();
    this.awarenessListeners.clear();
    this.readOnlyListeners.clear();
  }

  buildWsUrl() {
    const base = this.config.wsBaseUrl.replace(/\/+$/, '');
    const url = new URL(`${base}/${encodeURIComponent(this.config.docId)}`);
    if (this.config.token) {
      url.searchParams.set('token', this.config.token);
    }
    url.searchParams.set('userId', this.config.userId);
    url.searchParams.set('name', this.config.displayName);
    url.searchParams.set('role', this.config.role);
    return url.toString();
  }

  connect() {
    if (this.destroyed) return;

    this.setStatus(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting', null);

    const ws = new WebSocket(this.buildWsUrl());
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws || this.destroyed) return;
      this.reconnectAttempts = 0;
      this.setStatus('connected', null);

      const syncEncoder = encoding.createEncoder();
      encoding.writeVarUint(syncEncoder, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(syncEncoder, this.doc);
      this.sendBytes(encoding.toUint8Array(syncEncoder));

      const awarenessEncoder = encoding.createEncoder();
      encoding.writeVarUint(awarenessEncoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        awarenessEncoder,
        awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID])
      );
      this.sendBytes(encoding.toUint8Array(awarenessEncoder));
    });

    ws.addEventListener('message', (event) => {
      if (this.ws !== ws || this.destroyed) return;
      if (!(event.data instanceof ArrayBuffer)) return;

      this.handleIncomingMessage(new Uint8Array(event.data));
    });

    ws.addEventListener('close', (event) => {
      if (this.ws !== ws) return;
      this.ws = null;

      if (event.code === WS_CLOSE_UNAUTHORIZED || event.code === WS_CLOSE_FORBIDDEN) {
        this.shouldReconnect = false;
        this.setStatus(
          'unauthorized',
          event.reason || 'You do not have permission to collaborate on this document.'
        );
        return;
      }

      if (this.destroyed || !this.shouldReconnect) {
        this.setStatus('disconnected', null);
        return;
      }

      this.scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      if (this.ws !== ws || this.destroyed) return;
      if (this.status === 'connecting' || this.status === 'connected') {
        this.setStatus('reconnecting', 'Connection interrupted; retrying...');
      }
    });
  }

  handleIncomingMessage(rawData) {
    if (rawData.byteLength === 0) return;

    const decoder = decoding.createDecoder(rawData);
    const messageType = decoding.readVarUint(decoder);

    if (messageType === MESSAGE_SYNC) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      const syncMessageType = syncProtocol.readSyncMessage(decoder, encoder, this.doc, this);
      if (encoding.length(encoder) > 1) {
        this.sendBytes(encoding.toUint8Array(encoder));
      }
      if (
        syncMessageType === syncProtocol.messageYjsSyncStep2 ||
        syncMessageType === syncProtocol.messageYjsSyncStep1
      ) {
        this.setStatus('synced', null);
      }
      return;
    }

    if (messageType === MESSAGE_AWARENESS) {
      const update = decoding.readVarUint8Array(decoder);
      awarenessProtocol.applyAwarenessUpdate(this.awareness, update, this);
      return;
    }

    if (messageType === MESSAGE_READONLY_REJECTED) {
      const reason = decoding.readVarString(decoder);
      for (const listener of this.readOnlyListeners) {
        listener(reason);
      }
    }
  }

  scheduleReconnect() {
    this.clearReconnectTimer();
    const baseDelay = Math.min(500 * 2 ** this.reconnectAttempts, this.maxReconnectDelayMs);
    const jitter = Math.floor(Math.random() * 250);
    const delayMs = baseDelay + jitter;
    this.reconnectAttempts += 1;

    this.setStatus('reconnecting', `Reconnecting (attempt ${this.reconnectAttempts})...`);
    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, delayMs);
  }

  clearReconnectTimer() {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  closeSocket() {
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close(1000, 'Client disconnect');
      }
    }
  }

  sendBytes(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(payload);
    }
  }

  setStatus(status, errorMessage) {
    this.status = status;
    this.errorMessage = errorMessage;
    for (const listener of this.statusListeners) {
      listener(status, errorMessage);
    }
  }
}
