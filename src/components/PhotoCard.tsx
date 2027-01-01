import React, { useEffect, useState } from 'react';
import { PhotoItem } from '../core/types.ts';
import styles from './CorkboardCanvas.module.css';

function getItemTilt(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 37 + id.charCodeAt(i)) | 0;
  }
  return ((Math.abs(hash) % 51) - 25) / 10; // -2.5 to +2.5 deg
}

interface PhotoCardProps {
  item: PhotoItem;
  x: number;
  y: number;
  blob: Blob | undefined;
  selected: boolean;
  isLinkSource: boolean;
  linkModeActive: boolean;
  readOnly: boolean;
  onSelect: () => void;
  onStartDrag: (e: React.PointerEvent) => void;
  onUpdateCaption: (caption: string) => void;
  onStartLink: () => void;
  onCompleteLink: () => void;
  onDelete: () => void;
}

export const PhotoCard: React.FC<PhotoCardProps> = ({
  item,
  x,
  y,
  blob,
  selected,
  isLinkSource,
  linkModeActive,
  readOnly,
  onSelect,
  onStartDrag,
  onUpdateCaption,
  onStartLink,
  onCompleteLink,
  onDelete,
}) => {
  const [captionDraft, setCaptionDraft] = useState(item.caption);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    setCaptionDraft(item.caption);
  }, [item.caption, item.version]);

  useEffect(() => {
    if (!blob) {
      setObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  const commitCaption = () => {
    if (!readOnly && captionDraft !== item.caption) {
      onUpdateCaption(captionDraft);
    }
  };

  const tilt = getItemTilt(item.id);

  return (
    <div
      className={`${styles.card} ${styles.photoCard} ${
        selected ? styles.cardSelected : ''
      } ${isLinkSource ? styles.cardLinkSource : ''}`}
      style={{ left: x, top: y, transform: `rotate(${tilt}deg)` }}
      tabIndex={0}
      onFocus={onSelect}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (linkModeActive && !readOnly) {
          onCompleteLink();
          return;
        }
        onSelect();
        if (!readOnly && (e.target as HTMLElement).tagName !== 'INPUT') {
          onStartDrag(e);
        }
      }}
    >
      <div className={styles.pin} />

      {!readOnly && (
        <div
          className={styles.focusHandlesTop}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={styles.handleBtn}
            title="Drag to move"
            onPointerDown={(e) => {
              if (linkModeActive || readOnly) return;
              e.stopPropagation();
              onSelect();
              onStartDrag(e);
            }}
          >
            Move
          </button>
          <button
            type="button"
            className={styles.handleBtn}
            title="Link to another item"
            onClick={onStartLink}
          >
            Link
          </button>
          <button
            type="button"
            className={styles.handleBtn}
            title="Delete photo"
            onClick={onDelete}
          >
            ×
          </button>
        </div>
      )}

      <div className={styles.photoFrame}>
        {objectUrl ? (
          <img className={styles.photoImg} src={objectUrl} alt={item.caption || 'Pinned photo'} />
        ) : (
          <div className={styles.photoPlaceholder}>Developing...</div>
        )}
      </div>

      <input
        className={styles.captionInput}
        type="text"
        value={captionDraft}
        placeholder="Caption..."
        disabled={readOnly}
        maxLength={500}
        onFocus={onSelect}
        onPointerDown={(e) => e.stopPropagation()}
        onChange={(e) => setCaptionDraft(e.target.value)}
        onBlur={commitCaption}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
      />
    </div>
  );
};
