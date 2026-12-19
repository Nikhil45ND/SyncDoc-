import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';

export const MESSAGE_SYNC = 0;
export const MESSAGE_AWARENESS = 1;
export const MESSAGE_READONLY_REJECTED = 2;

export function encodeSyncStep1Message(doc) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_SYNC);
  syncProtocol.writeSyncStep1(encoder, doc);
  return encoding.toUint8Array(encoder);
}

export function encodeAwarenessUpdateMessage(awareness, clients) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
  encoding.writeVarUint8Array(
    encoder,
    awarenessProtocol.encodeAwarenessUpdate(awareness, clients)
  );
  return encoding.toUint8Array(encoder);
}

export function encodeDocUpdateMessage(update) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_SYNC);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

export function encodeReadOnlyNotice(reason) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_READONLY_REJECTED);
  encoding.writeVarString(encoder, reason);
  return encoding.toUint8Array(encoder);
}

/**
 * Processes an incoming binary Yjs/Awareness WebSocket frame.
 * Enforces read-only permissions for `viewer` connections by blocking SyncStep2
 * and Update mutations before they touch the shared Y.Doc.
 */
export function handleIncomingYjsMessage(rawData, ctx) {
  if (rawData.byteLength === 0) return;

  const decoder = decoding.createDecoder(rawData);
  const messageType = decoding.readVarUint(decoder);

  if (messageType === MESSAGE_SYNC) {
    const syncSubTypeDecoder = decoding.createDecoder(rawData);
    decoding.readVarUint(syncSubTypeDecoder);
    const syncMessageType = decoding.readVarUint(syncSubTypeDecoder);

    const isMutation =
      syncMessageType === syncProtocol.messageYjsSyncStep2 ||
      syncMessageType === syncProtocol.messageYjsUpdate;

    if (isMutation && ctx.role === 'viewer') {
      ctx.sendReply(encodeReadOnlyNotice('Viewers cannot modify this document.'));
      return;
    }

    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.readSyncMessage(decoder, encoder, ctx.doc, ctx.originTag);
    if (encoding.length(encoder) > 1) {
      ctx.sendReply(encoding.toUint8Array(encoder));
    }
    return;
  }

  if (messageType === MESSAGE_AWARENESS) {
    const update = decoding.readVarUint8Array(decoder);
    const awarenessDecoder = decoding.createDecoder(update);
    const count = decoding.readVarUint(awarenessDecoder);
    for (let i = 0; i < count; i += 1) {
      const clientId = decoding.readVarUint(awarenessDecoder);
      decoding.readVarUint(awarenessDecoder); // clock
      decoding.readVarString(awarenessDecoder); // state json
      ctx.trackAwarenessClient(clientId);
    }

    awarenessProtocol.applyAwarenessUpdate(ctx.awareness, update, ctx.originTag);
  }
}
