import React, { useEffect, useState } from 'react';
import { PhotoItem } from '../core/types.ts';
import styles from './CorkboardCanvas.module.css';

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

  return (
    <div
      className={`${styles.card} ${styles.photoCard} ${
        selected ? styles.cardSelected : ''
      } ${isLinkSource ? styles.cardLinkSource : ''}`}
      style={{ left: x, top: y }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (linkModeActive && !readOnly) {
          onCompleteLink();
          return;
        }
        onSelect();
      }}
    >
      <div className={styles.pin} />
      <div
        className={styles.cardHeader}
        onPointerDown={(e) => {
          if (linkModeActive || readOnly) return;
          e.stopPropagation();
          onSelect();
          onStartDrag(e);
        }}
      >
        <span style={{ fontSize: 11, color: 'rgba(42,33,24,0.55)', fontWeight: 600 }}>Photo</span>
        {!readOnly && (
          <div className={styles.cardHeaderActions} onPointerDown={(e) => e.stopPropagation()}>
            <button
              type="button"
              className={styles.iconBtn}
              title="Link to another item"
              onClick={onStartLink}
            >
              Link
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              title="Delete photo"
              onClick={onDelete}
            >
              ×
            </button>
          </div>
        )}
      </div>

      <div className={styles.photoFrame}>
        {objectUrl ? (
          <img className={styles.photoImg} src={objectUrl} alt={item.caption || 'Pinned photo'} />
        ) : (
          <div className={styles.photoPlaceholder}>Loading photo...</div>
        )}
      </div>

      <input
        className={styles.captionInput}
        type="text"
        value={captionDraft}
        placeholder="Add a caption..."
        disabled={readOnly}
        maxLength={500}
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
