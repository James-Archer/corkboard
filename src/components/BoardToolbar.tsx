import React, { useEffect, useRef, useState } from 'react';
import { PeerInfo } from '../network/transport.ts';
import styles from './CorkboardCanvas.module.css';

interface BoardToolbarProps {
  title: string;
  role: 'host' | 'guest';
  roomCode: string;
  hostPeerId: string | null;
  peers: PeerInfo[];
  zoom: number;
  linkModeActive: boolean;
  readOnly: boolean;
  onBack: () => void;
  onRenameBoard: (title: string) => void;
  onAddNote: () => void;
  onAddPhotoFile: (file: File) => void;
  onToggleLinkMode: () => void;
  onZoomChange: (nextZoom: number) => void;
}

export const BoardToolbar: React.FC<BoardToolbarProps> = ({
  title,
  role,
  roomCode,
  hostPeerId,
  peers,
  zoom,
  linkModeActive,
  readOnly,
  onBack,
  onRenameBoard,
  onAddNote,
  onAddPhotoFile,
  onToggleLinkMode,
  onZoomChange,
}) => {
  const [titleDraft, setTitleDraft] = useState(title);
  const [showShare, setShowShare] = useState(false);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTitleDraft(title);
  }, [title]);

  const shareUrl = (() => {
    const base = `${window.location.origin}${window.location.pathname}`;
    const hostParam = hostPeerId ? `&host=${encodeURIComponent(hostPeerId)}` : '';
    return `${base}#join=${encodeURIComponent(roomCode)}${hostParam}`;
  })();

  const copyText = async (text: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <>
      <div className={styles.toolbar}>
        <div className={styles.toolbarGroup}>
          <button type="button" className={styles.backBtn} onClick={onBack}>
            ← Boards
          </button>

          <input
            className={styles.boardTitleInput}
            type="text"
            value={titleDraft}
            disabled={readOnly}
            maxLength={120}
            aria-label="Board title"
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => {
              const trimmed = titleDraft.trim();
              if (!readOnly && trimmed && trimmed !== title) {
                onRenameBoard(trimmed);
              } else {
                setTitleDraft(title);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
          />
        </div>

        <div className={styles.toolbarGroup}>
          <button
            type="button"
            className={styles.toolBtn}
            disabled={readOnly}
            onClick={onAddNote}
          >
            + Note
          </button>

          <button
            type="button"
            className={styles.toolBtn}
            disabled={readOnly}
            onClick={() => fileInputRef.current?.click()}
          >
            + Photo
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onAddPhotoFile(file);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            className={`${styles.toolBtn} ${linkModeActive ? styles.toolBtnActive : ''}`}
            disabled={readOnly}
            onClick={onToggleLinkMode}
          >
            {linkModeActive ? 'Cancel Link' : 'Link Items'}
          </button>
        </div>

        <div className={styles.toolbarGroup}>
          <button
            type="button"
            className={styles.toolBtn}
            onClick={() => onZoomChange(Math.max(0.35, Number((zoom - 0.15).toFixed(2))))}
            aria-label="Zoom out"
          >
            −
          </button>
          <span className={styles.zoomLabel}>{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className={styles.toolBtn}
            onClick={() => onZoomChange(Math.min(2.2, Number((zoom + 0.15).toFixed(2))))}
            aria-label="Zoom in"
          >
            +
          </button>

          <span className={styles.peersBadge} title={peers.map((p) => p.displayName).join(', ')}>
            {peers.length || 1} online ({role})
          </span>

          <button type="button" className={styles.shareBtn} onClick={() => setShowShare(true)}>
            Share ({roomCode})
          </button>
        </div>
      </div>

      {showShare && (
        <div
          className={styles.shareModalBackdrop}
          role="dialog"
          aria-modal="true"
          onClick={() => setShowShare(false)}
        >
          <div className={styles.shareModal} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ margin: 0, fontSize: 18 }}>Share Corkboard</h2>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
              Anyone with this code or link can join while the host tab remains open.
            </p>

            <div className={styles.codeBox}>
              <span>{roomCode}</span>
              <button
                type="button"
                className={styles.toolBtn}
                onClick={() => void copyText(roomCode, 'code')}
              >
                {copied === 'code' ? 'Copied!' : 'Copy Code'}
              </button>
            </div>

            <div className={styles.linkBox}>
              <input className={styles.linkInput} type="text" readOnly value={shareUrl} />
              <button
                type="button"
                className={styles.shareBtn}
                onClick={() => void copyText(shareUrl, 'link')}
              >
                {copied === 'link' ? 'Copied!' : 'Copy Link'}
              </button>
            </div>

            <div>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                Connected Peers ({peers.length || 1})
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                {peers.length > 0
                  ? peers.map((p) => `${p.displayName} (${p.role})`).join(' · ')
                  : 'Waiting for peers...'}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className={styles.toolBtn}
                onClick={() => setShowShare(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
