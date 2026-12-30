import React, { useState } from 'react';
import { BoardSummary } from '../storage/db.ts';
import { TurnServerConfig, UserPreferences } from '../storage/prefs.ts';
import styles from './BoardManager.module.css';

interface BoardManagerProps {
  boards: BoardSummary[];
  prefs: UserPreferences;
  onCreateAndHost: (title: string) => void;
  onHostBoard: (boardId: string) => void;
  onDeleteBoard: (boardId: string) => void;
  onJoinByCode: (code: string) => void;
  onSavePrefs: (next: UserPreferences) => void;
}

export const BoardManager: React.FC<BoardManagerProps> = ({
  boards,
  prefs,
  onCreateAndHost,
  onHostBoard,
  onDeleteBoard,
  onJoinByCode,
  onSavePrefs,
}) => {
  const [newTitle, setNewTitle] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [showSettings, setShowSettings] = useState(false);

  const [displayName, setDisplayName] = useState(prefs.displayName);
  const [turnUrl, setTurnUrl] = useState(prefs.turnServer?.url ?? '');
  const [turnUsername, setTurnUsername] = useState(prefs.turnServer?.username ?? '');
  const [turnCredential, setTurnCredential] = useState(prefs.turnServer?.credential ?? '');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateAndHost(newTitle.trim() || 'Untitled Corkboard');
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length >= 4) {
      onJoinByCode(cleaned);
    }
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = turnUrl.trim();
    const turnServer: TurnServerConfig | null = trimmedUrl
      ? {
          url: trimmedUrl,
          username: turnUsername.trim(),
          credential: turnCredential.trim(),
        }
      : null;

    onSavePrefs({
      ...prefs,
      displayName: displayName.trim() || prefs.displayName,
      turnServer,
    });
    setShowSettings(false);
  };

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.brand}>
            <div className={styles.logo} aria-hidden="true">
              📌
            </div>
            <div>
              <h1 className={styles.title}>Corkboard</h1>
              <p className={styles.subtitle}>
                Serverless P2P corkboarding · Stored locally in your browser
              </p>
            </div>
          </div>

          <button
            type="button"
            className={styles.settingsBtn}
            onClick={() => {
              setDisplayName(prefs.displayName);
              setTurnUrl(prefs.turnServer?.url ?? '');
              setTurnUsername(prefs.turnServer?.username ?? '');
              setTurnCredential(prefs.turnServer?.credential ?? '');
              setShowSettings(true);
            }}
          >
            Settings ({prefs.displayName})
          </button>
        </header>

        <div className={styles.actionsGrid}>
          <section className={styles.panel}>
            <h2 className={styles.panelTitle}>Host a New Board</h2>
            <p className={styles.panelDesc}>
              Create a board and get a share code so others can collaborate live.
            </p>
            <form className={styles.rowForm} onSubmit={handleCreate}>
              <input
                className={styles.input}
                type="text"
                placeholder="Board title..."
                maxLength={120}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
              />
              <button type="submit" className={styles.primaryBtn}>
                Create &amp; Host
              </button>
            </form>
          </section>

          <section className={styles.panel}>
            <h2 className={styles.panelTitle}>Join a Session</h2>
            <p className={styles.panelDesc}>
              Enter the 6-character share code from a host.
            </p>
            <form className={styles.rowForm} onSubmit={handleJoin}>
              <input
                className={`${styles.input} ${styles.codeInput}`}
                type="text"
                placeholder="ABC234"
                maxLength={12}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
              />
              <button
                type="submit"
                className={styles.primaryBtn}
                disabled={joinCode.trim().length < 4}
              >
                Join
              </button>
            </form>
          </section>
        </div>

        <section className={styles.panel}>
          <h2 className={styles.panelTitle}>Your Local Boards</h2>
          <p className={styles.panelDesc}>
            Saved in browser IndexedDB. Open any board to resume hosting it.
          </p>

          {boards.length === 0 ? (
            <div className={styles.emptyState}>
              No saved boards yet. Create a board above to get started.
            </div>
          ) : (
            <div className={styles.boardsList}>
              {boards.map((board) => (
                <div key={board.id} className={styles.boardRow}>
                  <div className={styles.boardMeta}>
                    <span className={styles.boardName}>{board.title}</span>
                    <span className={styles.boardStats}>
                      {board.itemCount} items · {board.linkCount} links · Updated{' '}
                      {new Date(board.updatedAt).toLocaleString()}
                    </span>
                  </div>
                  <div className={styles.boardActions}>
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      onClick={() => onHostBoard(board.id)}
                    >
                      Open &amp; Host
                    </button>
                    <button
                      type="button"
                      className={styles.dangerBtn}
                      onClick={() => onDeleteBoard(board.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {showSettings && (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true">
          <form className={styles.modal} onSubmit={handleSaveSettings}>
            <h2 className={styles.modalTitle}>Preferences &amp; Network</h2>

            <label className={styles.field}>
              <span className={styles.fieldLabel}>Display Name</span>
              <input
                className={styles.input}
                type="text"
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </label>

            <label className={styles.field}>
              <span className={styles.fieldLabel}>Optional TURN Server URL</span>
              <input
                className={styles.input}
                type="text"
                placeholder="turn:relay.example.com:3478"
                value={turnUrl}
                onChange={(e) => setTurnUrl(e.target.value)}
              />
              <p className={styles.fieldHint}>
                Google STUN is enabled by default. Only needed if a strict firewall blocks direct P2P.
              </p>
            </label>

            <label className={styles.field}>
              <span className={styles.fieldLabel}>TURN Username (optional)</span>
              <input
                className={styles.input}
                type="text"
                value={turnUsername}
                onChange={(e) => setTurnUsername(e.target.value)}
              />
            </label>

            <label className={styles.field}>
              <span className={styles.fieldLabel}>TURN Credential (optional)</span>
              <input
                className={styles.input}
                type="password"
                value={turnCredential}
                onChange={(e) => setTurnCredential(e.target.value)}
              />
            </label>

            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => setShowSettings(false)}
              >
                Cancel
              </button>
              <button type="submit" className={styles.primaryBtn}>
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
