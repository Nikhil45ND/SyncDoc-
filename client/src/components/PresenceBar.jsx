const STATUS_LABELS = {
  connecting: 'Connecting',
  connected: 'Connected',
  synced: 'Synced',
  reconnecting: 'Reconnecting',
  disconnected: 'Disconnected',
  unauthorized: 'Access Denied',
};

export function PresenceBar({ docId, status, errorMessage, collaborators, onReconnect }) {
  return (
    <div className="presence-bar">
      <div className="presence-left">
        <span className="doc-badge">Room: {docId}</span>
        <span className={`status-pill status-${status}`}>
          <span className="status-dot" />
          {STATUS_LABELS[status]}
        </span>
        {errorMessage ? <span className="error-text">{errorMessage}</span> : null}
        {(status === 'disconnected' || status === 'reconnecting') && (
          <button type="button" className="btn-secondary" onClick={onReconnect}>
            Reconnect Now
          </button>
        )}
      </div>

      <div className="presence-users" aria-label="Online collaborators">
        {collaborators.map((collab) => (
          <div
            key={collab.clientId}
            className="collaborator-chip"
            style={{ borderColor: collab.color }}
            title={
              collab.activeBlockId
                ? `${collab.name} (${collab.role}) — editing ${collab.activeBlockId}`
                : `${collab.name} (${collab.role})`
            }
          >
            <span
              className="collaborator-avatar"
              style={{ backgroundColor: collab.color }}
            >
              {collab.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="collaborator-name">
              {collab.name}
              {collab.isSelf ? ' (You)' : ''}
            </span>
            <span className="collaborator-role">{collab.role}</span>
            {collab.activeBlockId ? (
              <span className="block-pill">{collab.activeBlockId}</span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
