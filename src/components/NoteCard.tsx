import React, { useEffect, useState } from 'react';
import { NoteColor, NoteItem } from '../core/types.ts';
import styles from './CorkboardCanvas.module.css';

const NOTE_COLORS: { id: NoteColor; hex: string; cls: string }[] = [
  { id: 'yellow', hex: '#f4e6b2', cls: styles.noteYellow ?? '' },
  { id: 'pink', hex: '#edd0c9', cls: styles.notePink ?? '' },
  { id: 'blue', hex: '#cfdde0', cls: styles.noteBlue ?? '' },
  { id: 'green', hex: '#d3dec1', cls: styles.noteGreen ?? '' },
  { id: 'orange', hex: '#f0d4ad', cls: styles.noteOrange ?? '' },
];

function getItemTilt(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  const normalized = ((Math.abs(hash) % 41) - 20) / 10; // -2.0 to +2.0 deg
  return normalized;
}

interface NoteCardProps {
  item: NoteItem;
  x: number;
  y: number;
  selected: boolean;
  isLinkSource: boolean;
  linkModeActive: boolean;
  readOnly: boolean;
  onSelect: () => void;
  onStartDrag: (e: React.PointerEvent) => void;
  onUpdateText: (text: string, color?: NoteColor) => void;
  onStartLink: () => void;
  onCompleteLink: () => void;
  onDelete: () => void;
}

export const NoteCard: React.FC<NoteCardProps> = ({
  item,
  x,
  y,
  selected,
  isLinkSource,
  linkModeActive,
  readOnly,
  onSelect,
  onStartDrag,
  onUpdateText,
  onStartLink,
  onCompleteLink,
  onDelete,
}) => {
  const [draft, setDraft] = useState(item.text);

  useEffect(() => {
    setDraft(item.text);
  }, [item.text, item.version]);

  const colorClass = NOTE_COLORS.find((c) => c.id === item.color)?.cls ?? styles.noteYellow;
  const tilt = getItemTilt(item.id);

  const commitIfChanged = () => {
    if (!readOnly && draft !== item.text) {
      onUpdateText(draft);
    }
  };

  return (
    <div
      className={`${styles.card} ${styles.noteCard} ${colorClass} ${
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
      }}
    >
      <div
        className={styles.pin}
        onPointerDown={(e) => {
          if (linkModeActive || readOnly) return;
          e.stopPropagation();
          onSelect();
          onStartDrag(e);
        }}
      />
      <div
        className={styles.cardDragZone}
        title={readOnly ? undefined : 'Drag to move'}
        onPointerDown={(e) => {
          if (linkModeActive || readOnly) return;
          e.stopPropagation();
          onSelect();
          onStartDrag(e);
        }}
      />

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
            title="Delete note"
            onClick={onDelete}
          >
            ×
          </button>
        </div>
      )}

      <textarea
        className={styles.noteTextarea}
        value={draft}
        placeholder="Write a note..."
        disabled={readOnly}
        maxLength={5000}
        onFocus={onSelect}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitIfChanged}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            (e.currentTarget as HTMLTextAreaElement).blur();
          }
        }}
      />

      {!readOnly && (
        <div
          className={styles.focusHandlesBottom}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {NOTE_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              className={styles.colorDot}
              style={{
                backgroundColor: c.hex,
                outline: item.color === c.id ? '2px solid #2b1f14' : 'none',
              }}
              aria-label={`Set note color ${c.id}`}
              onClick={() => {
                if (c.id !== item.color) {
                  onUpdateText(draft, c.id);
                }
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};
