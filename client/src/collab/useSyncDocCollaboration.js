import { useCallback, useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';
import { SyncDocProvider } from './SyncDocProvider';

export function useSyncDocCollaboration(config) {
  const [status, setStatus] = useState('connecting');
  const [errorMessage, setErrorMessage] = useState(null);
  const [readOnlyNotice, setReadOnlyNotice] = useState(null);
  const [collaborators, setCollaborators] = useState([]);

  const { ydoc, provider } = useMemo(() => {
    const doc = new Y.Doc({ gc: true });
    const collabProvider = new SyncDocProvider(doc, config);
    return { ydoc: doc, provider: collabProvider };
  }, [
    config.wsBaseUrl,
    config.docId,
    config.userId,
    config.displayName,
    config.role,
    config.color,
    config.token,
  ]);

  useEffect(() => {
    setReadOnlyNotice(null);
    const unsubStatus = provider.onStatusChange((nextStatus, nextError) => {
      setStatus(nextStatus);
      setErrorMessage(nextError);
    });
    const unsubAwareness = provider.onAwarenessChange((nextCollaborators) => {
      setCollaborators(nextCollaborators);
    });
    const unsubReadOnly = provider.onReadOnlyNotice((reason) => {
      setReadOnlyNotice(reason);
    });

    return () => {
      unsubStatus();
      unsubAwareness();
      unsubReadOnly();
      provider.destroy();
      ydoc.destroy();
    };
  }, [provider, ydoc]);

  const setActiveBlock = useCallback(
    (blockId) => {
      provider.setActiveBlock(blockId);
    },
    [provider]
  );

  const reconnect = useCallback(() => {
    provider.reconnect();
  }, [provider]);

  return {
    ydoc,
    provider,
    status,
    errorMessage,
    readOnlyNotice,
    collaborators,
    setActiveBlock,
    reconnect,
  };
}
