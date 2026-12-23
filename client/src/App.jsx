import { useMemo, useState } from 'react';
import { useSyncDocCollaboration } from './collab/useSyncDocCollaboration';
import { CollaborativeEditor } from './components/CollaborativeEditor';
import { PresenceBar } from './components/PresenceBar';

const COLORS = ['#2563EB', '#DC2626', '#059669', '#D97706', '#7C3AED', '#DB2777'];

function pickColor(seed) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return COLORS[hash % COLORS.length] ?? '#2563EB';
}

function readInitialParam(key, fallback) {
  if (typeof window === 'undefined') return fallback;
  const params = new URLSearchParams(window.location.search);
  const val = params.get(key)?.trim();
  return val && val.length > 0 ? val : fallback;
}

function readInitialRole() {
  const raw = readInitialParam('role', 'editor');
  if (raw === 'owner' || raw === 'editor' || raw === 'viewer') return raw;
  return 'editor';
}

export function App() {
  const wsBaseUrl =
    import.meta.env.VITE_COLLAB_WS_URL?.trim() || 'ws://localhost:4001/collab';

  const [docId, setDocId] = useState(() => readInitialParam('doc', 'internship-report'));
  const [userName, setUserName] = useState(() =>
    readInitialParam('name', `User-${Math.floor(100 + Math.random() * 900)}`)
  );
  const [role, setRole] = useState(() => readInitialRole());
  const [draftDocId, setDraftDocId] = useState(docId);
  const [draftName, setDraftName] = useState(userName);

  const userId = useMemo(
    () => userName.toLowerCase().replace(/[^a-z0-9_-]/g, '-') || 'guest',
    [userName]
  );
  const userColor = useMemo(() => pickColor(userId), [userId]);

  const collab = useSyncDocCollaboration({
    wsBaseUrl,
    docId,
    userId,
    displayName: userName,
    role,
    color: userColor,
  });

  const handleApplySession = (e) => {
    e.preventDefault();
    const cleanDoc = draftDocId.trim() || 'internship-report';
    const cleanName = draftName.trim() || 'Collaborator';
    setDocId(cleanDoc);
    setUserName(cleanName);
  };

  const secondTabUrl = useMemo(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('doc', docId);
    url.searchParams.set('name', 'Teammate-2');
    url.searchParams.set('role', 'editor');
    return url.toString();
  }, [docId]);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <h1>SyncDoc — Real-Time Collaboration</h1>
          <p className="subtitle">
            Yjs CRDT + WebSocket Rooms, Live Cursors, Presence, Reconnection &amp; Autosave
          </p>
        </div>

        <a
          href={secondTabUrl}
          target="_blank"
          rel="noreferrer"
          className="btn-primary"
        >
          Open 2nd Collaborator Tab
        </a>
      </header>

      <form className="session-controls" onSubmit={handleApplySession}>
        <label>
          Document Room
          <input
            type="text"
            value={draftDocId}
            onChange={(e) => setDraftDocId(e.target.value)}
            placeholder="e.g. internship-report"
          />
        </label>

        <label>
          Display Name
          <input
            type="text"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder="Your name"
          />
        </label>

        <label>
          Role
          <select
            value={role}
            onChange={(e) => {
              const next = e.target.value;
              if (next === 'owner' || next === 'editor' || next === 'viewer') {
                setRole(next);
              }
            }}
          >
            <option value="owner">Owner (Read/Write)</option>
            <option value="editor">Editor (Read/Write)</option>
            <option value="viewer">Viewer (Read-Only)</option>
          </select>
        </label>

        <button type="submit" className="btn-secondary">
          Join Room
        </button>
      </form>

      <PresenceBar
        docId={docId}
        status={collab.status}
        errorMessage={collab.errorMessage}
        collaborators={collab.collaborators}
        onReconnect={collab.reconnect}
      />

      {collab.readOnlyNotice ? (
        <div className="warning-banner">{collab.readOnlyNotice}</div>
      ) : null}

      <CollaborativeEditor
        ydoc={collab.ydoc}
        provider={collab.provider}
        userName={userName}
        userColor={userColor}
        role={role}
        collaborators={collab.collaborators}
        onActiveBlockChange={collab.setActiveBlock}
      />
    </div>
  );
}

export default App;
